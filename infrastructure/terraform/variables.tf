variable "kubeconfig_path" {
  description = "Kubeconfig used by Terraform itself (cluster-admin on the local cluster)."
  type        = string
  default     = "~/.kube/config"
}

variable "kube_context" {
  description = "Context in kubeconfig_path that points at the target cluster."
  type        = string
  default     = "minikube"
}

variable "environments" {
  description = <<-EOT
    Environments kk-payments is deployed to, keyed by environment name.

    create_namespace: false means the namespace already exists and is only
    given the deployer Role (production runs in the built-in default namespace).
    quota: null means no ResourceQuota or LimitRange is applied.
  EOT
  type = map(object({
    namespace        = string
    create_namespace = bool
    quota = optional(object({
      requests_cpu    = string
      requests_memory = string
      limits_cpu      = string
      limits_memory   = string
      pods            = number
    }))
  }))

  validation {
    condition     = alltrue([for e in values(var.environments) : can(regex("^[a-z0-9]([-a-z0-9]*[a-z0-9])?$", e.namespace))])
    error_message = "Each namespace must be a valid DNS label (lowercase letters, digits and hyphens)."
  }

  validation {
    condition     = length(distinct([for e in values(var.environments) : e.namespace])) == length(var.environments)
    error_message = "Two environments cannot share a namespace."
  }
}

variable "ci_namespace" {
  description = "Namespace that holds the CI deployer ServiceAccount and its token."
  type        = string
  default     = "kijani-ci"
}

variable "deployer_kubeconfig_path" {
  description = "Where to write the deployer kubeconfig that Jenkins mounts as a secret. Must be outside the repository."
  type        = string
  default     = "~/.kijanikiosk-ci/kk_deployer_kubeconfig"
}
