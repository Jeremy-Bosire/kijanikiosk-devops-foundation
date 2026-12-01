locals {
  labels = {
    "app.kubernetes.io/part-of"    = "kijanikiosk"
    "app.kubernetes.io/managed-by" = "terraform"
    "kijanikiosk.io/environment"   = var.name
  }
}

resource "kubernetes_namespace_v1" "this" {
  count = var.create_namespace ? 1 : 0

  metadata {
    name   = var.namespace
    labels = local.labels
  }
}

locals {
  # Everything below waits for the namespace when this module creates it.
  namespace = var.create_namespace ? kubernetes_namespace_v1.this[0].metadata[0].name : var.namespace
}

# Caps what the environment can request, so staging cannot starve production
# on a shared node.
resource "kubernetes_resource_quota_v1" "this" {
  count = var.quota == null ? 0 : 1

  metadata {
    name      = "environment-quota"
    namespace = local.namespace
    labels    = local.labels
  }

  spec {
    hard = {
      "requests.cpu"    = var.quota.requests_cpu
      "requests.memory" = var.quota.requests_memory
      "limits.cpu"      = var.quota.limits_cpu
      "limits.memory"   = var.quota.limits_memory
      "pods"            = var.quota.pods
    }
  }
}

# A quota on cpu and memory rejects any pod that does not declare them. The
# LimitRange gives such containers a small default instead of a hard failure.
resource "kubernetes_limit_range_v1" "this" {
  count = var.quota == null ? 0 : 1

  metadata {
    name      = "container-defaults"
    namespace = local.namespace
    labels    = local.labels
  }

  spec {
    limit {
      type = "Container"
      default = {
        cpu    = "250m"
        memory = "128Mi"
      }
      default_request = {
        cpu    = "50m"
        memory = "64Mi"
      }
    }
  }
}

# What the pipeline may do in this namespace: manage the kk-payments
# Deployment and Service and read pods for diagnosis. It cannot read Secrets,
# edit ConfigMaps, or touch RBAC, quotas or network policy.
resource "kubernetes_role_v1" "deployer" {
  metadata {
    name      = "kk-deployer"
    namespace = local.namespace
    labels    = local.labels
  }

  rule {
    api_groups = ["apps"]
    resources  = ["deployments"]
    verbs      = ["get", "list", "watch", "create", "update", "patch"]
  }

  rule {
    api_groups = ["apps"]
    resources  = ["replicasets"]
    verbs      = ["get", "list", "watch"]
  }

  rule {
    api_groups = [""]
    resources  = ["services"]
    verbs      = ["get", "list", "watch", "create", "update", "patch"]
  }

  rule {
    api_groups = [""]
    resources  = ["pods", "pods/log", "events"]
    verbs      = ["get", "list", "watch"]
  }

  rule {
    api_groups     = [""]
    resources      = ["configmaps"]
    resource_names = ["kk-payments-config"]
    verbs          = ["get"]
  }
}

resource "kubernetes_role_binding_v1" "deployer" {
  metadata {
    name      = "kk-deployer"
    namespace = local.namespace
    labels    = local.labels
  }

  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "Role"
    name      = kubernetes_role_v1.deployer.metadata[0].name
  }

  subject {
    kind      = "ServiceAccount"
    name      = var.deployer.name
    namespace = var.deployer.namespace
  }
}
