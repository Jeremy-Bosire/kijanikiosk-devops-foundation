# Staging is created and capped by this configuration. Production is the
# cluster's existing default namespace: Terraform does not create or cap it,
# it only grants the CI deployer access to it.
environments = {
  staging = {
    namespace        = "kijani-staging"
    create_namespace = true
    # Sized for two kk-payments pods (one serving, one surging during a
    # rollout) with headroom, so staging cannot starve production.
    quota = {
      requests_cpu    = "500m"
      requests_memory = "512Mi"
      limits_cpu      = "2"
      limits_memory   = "1Gi"
      pods            = 6
    }
  }

  production = {
    namespace        = "default"
    create_namespace = false
  }
}
