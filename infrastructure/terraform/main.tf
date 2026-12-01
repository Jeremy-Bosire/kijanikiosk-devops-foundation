locals {
  labels = {
    "app.kubernetes.io/part-of"    = "kijanikiosk"
    "app.kubernetes.io/managed-by" = "terraform"
  }

  # Cluster address for the deployer kubeconfig, read from the operator's own
  # kubeconfig so it is never typed twice.
  kubeconfig     = yamldecode(file(pathexpand(var.kubeconfig_path)))
  context        = one([for c in local.kubeconfig.contexts : c.context if c.name == var.kube_context])
  cluster_server = one([for c in local.kubeconfig.clusters : c.cluster.server if c.name == local.context.cluster])
}

# --- CI identity --------------------------------------------------------------

resource "kubernetes_namespace_v1" "ci" {
  metadata {
    name   = var.ci_namespace
    labels = local.labels
  }
}

resource "kubernetes_service_account_v1" "deployer" {
  metadata {
    name      = "jenkins-deployer"
    namespace = kubernetes_namespace_v1.ci.metadata[0].name
    labels    = local.labels
  }
}

# Long-lived token for the ServiceAccount. Jenkins runs outside the cluster,
# so it cannot use a projected (auto-rotating) token.
resource "kubernetes_secret_v1" "deployer_token" {
  metadata {
    name      = "jenkins-deployer-token"
    namespace = kubernetes_namespace_v1.ci.metadata[0].name
    labels    = local.labels
    annotations = {
      "kubernetes.io/service-account.name" = kubernetes_service_account_v1.deployer.metadata[0].name
    }
  }

  type                           = "kubernetes.io/service-account-token"
  wait_for_service_account_token = true
}

# --- Environments -------------------------------------------------------------

module "environment" {
  source   = "./modules/environment"
  for_each = var.environments

  name             = each.key
  namespace        = each.value.namespace
  create_namespace = each.value.create_namespace
  quota            = each.value.quota

  deployer = {
    name      = kubernetes_service_account_v1.deployer.metadata[0].name
    namespace = kubernetes_service_account_v1.deployer.metadata[0].namespace
  }
}

# --- Handoff to Jenkins -------------------------------------------------------

# Written outside the repository with mode 0600. ci/docker-compose.yml mounts
# it into Jenkins as a Docker secret.
resource "local_sensitive_file" "deployer_kubeconfig" {
  filename        = pathexpand(var.deployer_kubeconfig_path)
  file_permission = "0600"

  content = yamlencode({
    apiVersion      = "v1"
    kind            = "Config"
    current-context = "kk-deployer"
    clusters = [{
      name = "kijanikiosk"
      cluster = {
        server                     = local.cluster_server
        certificate-authority-data = base64encode(kubernetes_secret_v1.deployer_token.data["ca.crt"])
      }
    }]
    users = [{
      name = "jenkins-deployer"
      user = { token = kubernetes_secret_v1.deployer_token.data["token"] }
    }]
    contexts = [{
      name    = "kk-deployer"
      context = { cluster = "kijanikiosk", user = "jenkins-deployer" }
    }]
  })
}
