FROM jenkins/jenkins:2.580.1-lts-jdk21

USER root
# Docker CLI only (no daemon): Jenkins talks to the host daemon via the mounted socket
# to build images and to start the pinned agent containers.
ARG DOCKER_CLI_VERSION=27.3.1
RUN curl -fsSL "https://download.docker.com/linux/static/stable/x86_64/docker-${DOCKER_CLI_VERSION}.tgz" \
      | tar -xz -C /usr/local/bin --strip-components=1 docker/docker \
 && docker --version

USER jenkins
COPY plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt

# Deploy tooling for the staging and production stages: kubectl (with built-in
# kustomize) and jq for the smoke test. The kubectl download is checked against
# the published SHA-256. Added after the plugin layer so plugins stay cached.
USER root
ARG KUBECTL_VERSION=v1.37.2
RUN curl -fsSL --retry 5 --retry-all-errors -o /usr/local/bin/kubectl "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/amd64/kubectl" \
 && echo "$(curl -fsSL --retry 5 "https://dl.k8s.io/release/${KUBECTL_VERSION}/bin/linux/amd64/kubectl.sha256")  /usr/local/bin/kubectl" | sha256sum -c - \
 && chmod 0755 /usr/local/bin/kubectl \
 && apt-get update && apt-get install -y --no-install-recommends jq \
 && rm -rf /var/lib/apt/lists/* \
 && kubectl version --client && jq --version
USER jenkins
