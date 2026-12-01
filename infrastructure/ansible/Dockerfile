# Ansible toolbox. infrastructure/provision.sh runs the playbook in this image
# when ansible-playbook is not installed on the host, so the only host
# prerequisites are Docker, minikube, kubectl and Terraform.
FROM python:3.13-slim

COPY requirements.txt requirements.yml /tmp/
RUN pip install --no-cache-dir -r /tmp/requirements.txt \
 && ansible-galaxy collection install -r /tmp/requirements.yml -p /usr/share/ansible/collections \
 && rm /tmp/requirements.txt /tmp/requirements.yml

# The container runs as the calling user's UID, which has no passwd entry and
# no home directory inside the image. Ansible needs a user name and a HOME.
ENV USER=ansible \
    HOME=/tmp \
    ANSIBLE_LOCAL_TEMP=/tmp/.ansible/tmp \
    ANSIBLE_REMOTE_TEMP=/tmp/.ansible/remote \
    ANSIBLE_FORCE_COLOR=0 \
    PYTHONUNBUFFERED=1

WORKDIR /work/infrastructure/ansible
ENTRYPOINT ["ansible-playbook"]
