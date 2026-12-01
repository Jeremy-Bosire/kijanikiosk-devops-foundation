output "environments" {
  description = "Environment name -> namespace. infrastructure/provision.sh turns this into the Ansible inventory."
  value       = { for name, env in module.environment : name => { namespace = env.namespace, quota_applied = env.quota_applied } }
}

output "ci_namespace" {
  description = "Namespace holding the CI deployer ServiceAccount."
  value       = kubernetes_namespace_v1.ci.metadata[0].name
}

output "deployer_service_account" {
  description = "ServiceAccount the pipeline deploys as."
  value       = "${kubernetes_service_account_v1.deployer.metadata[0].namespace}/${kubernetes_service_account_v1.deployer.metadata[0].name}"
}

output "deployer_kubeconfig_path" {
  description = "Kubeconfig for the deployer, mounted into Jenkins as a secret."
  value       = local_sensitive_file.deployer_kubeconfig.filename
}

output "cluster_server" {
  description = "API server address written into the deployer kubeconfig."
  value       = local.cluster_server
}
