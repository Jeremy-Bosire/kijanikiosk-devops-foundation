output "namespace" {
  description = "Namespace the environment runs in."
  value       = local.namespace
}

output "quota_applied" {
  description = "Whether a ResourceQuota and LimitRange were applied."
  value       = var.quota != null
}
