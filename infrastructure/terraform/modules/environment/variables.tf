variable "name" {
  description = "Environment name, for example staging."
  type        = string
}

variable "namespace" {
  description = "Namespace the environment runs in."
  type        = string
}

variable "create_namespace" {
  description = "Create the namespace. False for namespaces that already exist, such as default."
  type        = bool
}

variable "quota" {
  description = "ResourceQuota for the namespace. Null applies no quota and no LimitRange."
  type = object({
    requests_cpu    = string
    requests_memory = string
    limits_cpu      = string
    limits_memory   = string
    pods            = number
  })
  default = null
}

variable "deployer" {
  description = "ServiceAccount that the pipeline deploys with."
  type = object({
    name      = string
    namespace = string
  })
}
