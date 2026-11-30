# Remote state lives in the cluster it describes, as a Secret in kube-system
# (tfstate-default-kijanikiosk), with locking through a Lease object.
#
# Why not the Week 4 MinIO backend: that needed a separate MinIO container
# running before every plan. This backend needs nothing beyond the cluster, so
# a clean checkout can run `terraform init` straight away. The trade-off is
# that deleting the cluster deletes the state with it, which is acceptable
# here because every resource in the state lives in that same cluster.
#
# Backend blocks cannot use variables, so the context name is fixed.
terraform {
  backend "kubernetes" {
    secret_suffix  = "kijanikiosk"
    namespace      = "kube-system"
    config_path    = "~/.kube/config"
    config_context = "minikube"
  }
}
