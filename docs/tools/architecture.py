#!/usr/bin/env python3
"""Generates docs/architecture.svg. Rendered to PNG by docs/tools/build-docs.sh.

The diagram is code so that it can be changed in a pull request alongside the
system it describes. Every arrow carries a label saying what crosses it.
"""
import sys
from xml.sax.saxutils import escape

W, H = 2080, 1270
FONT = "DejaVu Sans, Liberation Sans, Arial, sans-serif"
INK = "#1f2933"
MUTED = "#52606d"
LINE = "#3e4c59"

out = []


def rect(x, y, w, h, fill="#ffffff", stroke="#9aa5b1", sw=1.5, rx=8, dash=None):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{d}/>')


def text(x, y, s, size=13, weight="normal", fill=INK, anchor="start", rotate=None):
    r = f' transform="rotate({rotate} {x} {y})"' if rotate is not None else ""
    out.append(
        f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}" font-weight="{weight}" '
        f'fill="{fill}" text-anchor="{anchor}"{r}>{escape(s)}</text>'
    )


def box(x, y, w, h, title, lines=(), fill="#ffffff", stroke="#9aa5b1", title_size=14, line_size=12):
    rect(x, y, w, h, fill=fill, stroke=stroke)
    block = title_size + len(lines) * (line_size + 5)
    ty = y + (h - block) / 2 + title_size - 1
    text(x + w / 2, ty, title, size=title_size, weight="bold", anchor="middle")
    for i, line in enumerate(lines):
        text(x + w / 2, ty + (i + 1) * (line_size + 5), line, size=line_size, fill=MUTED, anchor="middle")


def group(x, y, w, h, title, fill, stroke, subtitle=None):
    rect(x, y, w, h, fill=fill, stroke=stroke, sw=2, rx=12)
    text(x + 16, y + 26, title, size=15, weight="bold", fill=stroke)
    if subtitle:
        text(x + 16, y + 45, subtitle, size=11.5, fill=MUTED)


def label(x, y, lines, size=11.5, rotate=None, color=INK):
    """Text on a white plate, centred on (x, y). Sits on top of the arrow it describes."""
    if isinstance(lines, str):
        lines = [lines]
    width = max(len(s) for s in lines) * size * 0.56 + 12
    height = len(lines) * (size + 4) + 6
    r = f' transform="rotate({rotate} {x} {y})"' if rotate is not None else ""
    out.append(f"<g{r}>")
    out.append(f'<rect x="{x - width / 2}" y="{y - height / 2}" width="{width}" height="{height}" rx="4" fill="#ffffff" stroke="#cbd2d9" stroke-width="0.8"/>')
    for i, s in enumerate(lines):
        ty = y - height / 2 + 3 + (i + 1) * (size + 4) - 4
        out.append(f'<text x="{x}" y="{ty}" font-family="{FONT}" font-size="{size}" fill="{color}" text-anchor="middle">{escape(s)}</text>')
    out.append("</g>")


def arrow(points, color=LINE, both=False, dash=None, width=1.8):
    pts = " ".join(f"{x},{y}" for x, y in points)
    marker = "arrow-red" if color != LINE else "arrow"
    start = f' marker-start="url(#{marker}-start)"' if both else ""
    d = f' stroke-dasharray="{dash}"' if dash else ""
    out.append(f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="{width}"{d} marker-end="url(#{marker})"{start}/>')


# ----------------------------------------------------------------------------
out.append(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">')
out.append(
    """<defs>
  <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#3e4c59"/></marker>
  <marker id="arrow-start" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M10,0 L0,5 L10,10 z" fill="#3e4c59"/></marker>
  <marker id="arrow-red" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#c0392b"/></marker>
</defs>"""
)
rect(0, 0, W, H, fill="#f8f9fb", stroke="#f8f9fb", rx=0)
text(30, 38, "KijaniKiosk end-to-end delivery: architecture", size=22, weight="bold")
text(W - 30, 38, "Track A · everything runs on one Linux host · arrows are labelled with what crosses them", size=12.5, fill=MUTED, anchor="end")

# --- groups -------------------------------------------------------------------
group(30, 140, 240, 230, "provision.sh", "#f5f0ff", "#6b46c1", "run by the operator")
group(400, 130, 470, 470, "Docker host: delivery stack", "#f0f4f8", "#486581", "ci/docker-compose.yml")
group(1090, 130, 930, 720, "minikube cluster (Kubernetes v1.37)", "#eef6ff", "#1f6feb", "192.168.49.2")
# The receipt chain's title sits at the bottom left of its box: arrows enter from the top.
rect(400, 905, 1620, 345, fill="#f0f4f8", stroke="#486581", sw=2, rx=12)
text(425, 1158, "Docker host: serverless receipt chain", size=15, weight="bold", fill="#486581")
text(425, 1178, "serverless-offline + local S3 endpoint, one container per stage", size=11.5, fill=MUTED)
text(425, 1195, "(kk-receipts-staging :4569, kk-receipts-production :4570)", size=11.5, fill=MUTED)

# --- left column --------------------------------------------------------------
box(48, 195, 204, 62, "Ansible", ["site.yml, 2 roles"], stroke="#6b46c1")
box(48, 290, 204, 62, "Terraform", ["kubernetes provider"], stroke="#6b46c1")
box(30, 425, 240, 50, "Developer")
box(30, 525, 240, 64, "GitHub repository", ["feature/* → develop → main"])
box(30, 690, 240, 56, "Approver", ["a person, in the Jenkins UI"])

# --- delivery stack -----------------------------------------------------------
box(425, 180, 420, 70, "kk-registry", ["registry:2.8.3 · images kk-payments:<semver>-<sha>"])
rect(425, 300, 420, 270)
text(635, 328, "Jenkins: kijanikiosk-payments pipeline", size=14, weight="bold", anchor="middle")
jenkins_lines = [
    ("Build and Verify", "lint · unit tests · npm audit"),
    ("", "promtool rule tests · manifest check · image"),
    ("Staging", "deploy → smoke test (7 checks)"),
    ("Approve Production", "input step, reason required"),
    ("Production", "deploy same digest → verify"),
    ("On failure", "rollout undo / redeploy previous image"),
]
for i, (head, body) in enumerate(jenkins_lines):
    y = 362 + i * 32
    if head:
        text(445, y, head, size=12, weight="bold")
    text(585, y, body, size=11.5, fill=MUTED)

# --- cluster ------------------------------------------------------------------
group(1115, 180, 400, 220, "namespace monitoring", "#ffffff", "#0b7285")
box(1140, 222, 350, 74, "Prometheus", ["5 alert rules from monitoring/alert-rules.yml", "UI and alerts on NodePort 30090"], stroke="#0b7285")
box(1140, 340, 350, 44, "kube-state-metrics", stroke="#0b7285")

group(1585, 180, 400, 220, "namespaces kijani-ci · kube-system", "#ffffff", "#52606d")
box(1610, 228, 350, 64, "ServiceAccount jenkins-deployer", ["token → deployer kubeconfig"], stroke="#52606d")
box(1610, 312, 350, 64, "Terraform state", ["Secret + Lease lock in kube-system"], stroke="#52606d")


def environment(x, name, ns, color, replicas, port, db):
    group(x, 480, 400, 320, f"namespace {ns} ({name})", "#ffffff", color)
    text(x + 16, 528, f"ConfigMap kk-payments-config: DB_HOST={db}", size=10.5, fill=MUTED)
    text(x + 16, 546, "Secret kk-payments-receipts · NetworkPolicy · Role kk-deployer", size=10.5, fill=MUTED)
    text(x + 16, 564, "ResourceQuota + LimitRange" if name == "staging" else "no quota (not capped by Terraform)", size=10.5, fill=MUTED)
    box(x + 25, 590, 350, 180, "Deployment kk-payments", [
        f"{replicas} · NodePort {port}",
        "same manifest: k8s/base/deployment.yaml",
        "probes /health /ready · /metrics",
        "JSON logs · limits · non-root",
    ], stroke=color)


environment(1115, "staging", "kijani-staging", "#b7791f", "1 replica", 30081, "payments-db.staging…")
environment(1585, "production", "default", "#2f855a", "2 replicas", 30001, "payments-db.prod…")

box(1840, 52, 200, 44, "Kiosk / API client")

# --- receipt chain ------------------------------------------------------------
BUCKET = dict(fill="#fff8e6", stroke="#b7791f", title_size=11.5, line_size=10.5)
FUNC = dict(fill="#e6fffa", stroke="#2c7a7b", title_size=12, line_size=10.5)
row_y, row_h = 985, 62
chain = [
    ("b", 425, 200, "kk-payments-receipts-staging", ["S3 bucket"]),
    ("f", 668, 170, "kk-receipt-validator", ["function"]),
    ("b", 881, 200, "kk-receipts-validated-staging", ["S3 bucket"]),
    ("f", 1124, 170, "kk-receipt-formatter", ["function"]),
    ("b", 1337, 200, "kk-receipts-formatted-staging", ["S3 bucket"]),
    ("f", 1580, 170, "kk-notifier", ["function"]),
    ("b", 1793, 200, "kk-notifications-staging", ["S3 bucket"]),
]
for kind, x, w, title, lines in chain:
    box(x, row_y, w, row_h, title, lines, **(BUCKET if kind == "b" else FUNC))
box(881, 1085, 200, 44, "kk-receipts-rejected-staging", **BUCKET)
box(1337, 1160, 656, 66, "kk-receipts-production", [
    "the same three functions with STAGE=production and its own kk-*-production buckets",
], fill="#f0fff4", stroke="#2f855a", title_size=12.5, line_size=11)
text(425, 1218, "Stands in for AWS Lambda + S3. An AWS deployment of the same serverless.yml is out of scope and has not been run.", size=11.5, fill=MUTED)

# --- arrows (drawn after boxes, labels last so they sit on top) -----------------
labels = []

# Developer -> GitHub -> Jenkins
arrow([(150, 475), (150, 525)])
labels.append((150, 499, "git push · pull request", None))
arrow([(270, 556), (425, 556)])
labels.append((347, 556, ["poll every 2 min:", "new commits on main"], None))

# Approver -> Jenkins
arrow([(270, 718), (600, 718), (600, 570)])
labels.append((440, 718, "approval + reason (who and why)", None))

# Terraform -> Jenkins (kubeconfig)
arrow([(150, 352), (150, 400), (360, 400), (360, 330), (425, 330)])
labels.append((262, 400, "deployer kubeconfig (secret file)", None))

# Ansible / Terraform -> Kubernetes API
arrow([(252, 226), (285, 226), (285, 75), (1785, 75), (1785, 130)])
labels.append((1010, 75, "Ansible → Kubernetes API: ConfigMap, Secret and NetworkPolicy per environment; Prometheus, kube-state-metrics and the alert rules", None))
arrow([(252, 320), (310, 320), (310, 104), (1250, 104), (1250, 130)])
labels.append((760, 104, "Terraform → Kubernetes API: Namespace, ResourceQuota, LimitRange, Role + RoleBinding, ServiceAccount token", None))

# Jenkins <-> registry -> cluster
arrow([(635, 300), (635, 250)])
labels.append((635, 275, "docker push image", None))
arrow([(845, 215), (1090, 215)])
labels.append((967, 215, ["containerd pulls", "the image by digest"], None))

# Jenkins -> production (after approval)
arrow([(845, 440), (1550, 440), (1550, 640), (1610, 640)])
labels.append((962, 440, ["after approval: kubectl apply -k,", "same digest, then verify :30001"], None))

# Jenkins -> staging
arrow([(845, 500), (1050, 500), (1050, 650), (1140, 650)])
labels.append((950, 500, "kubectl apply -k (staging)", None))
arrow([(845, 545), (930, 545), (930, 715), (1140, 715)])
labels.append((930, 640, ["smoke test:", "HTTP :30081"], None))

# Prometheus scrapes
arrow([(1140, 270), (1102, 270), (1102, 620), (1140, 620)])
labels.append((1102, 350, "scrape /metrics 15s", -90))
arrow([(1400, 222), (1400, 160), (2002, 160), (2002, 680), (1960, 680)])
labels.append((1640, 160, "scrape /metrics every 15s", None))
arrow([(1315, 296), (1315, 340)])
labels.append((1315, 318, "scrape pod + deployment state", None))

# Environment isolation
out.append('<line x1="1492" y1="745" x2="1608" y2="745" stroke="#c0392b" stroke-width="2" stroke-dasharray="6 4"/>')
out.append('<path d="M1541,736 L1559,754 M1559,736 L1541,754" stroke="#c0392b" stroke-width="3"/>')
labels.append((1550, 706, ["blocked by", "NetworkPolicy"], None, "#c0392b"))

# Kiosk
arrow([(1940, 96), (1940, 130)])
labels.append((1940, 113, "HTTP :30001 /quote /payments", None))

# Integration seam: kk-payments <-> receipt chain
arrow([(1200, 770), (1200, 870), (525, 870), (525, 985)])
labels.append((860, 870, "PutObject receipt event rcpt_<uuid>.json", None))
arrow([(1893, 985), (1893, 880), (1430, 880), (1430, 770)])
labels.append((1660, 880, "GetObject delivery record", None))
arrow([(1960, 740), (2050, 740), (2050, 1193), (1993, 1193)], both=True)
labels.append((2050, 960, "PutObject receipt / GetObject delivery record", -90))

# Chain steps
steps = [(625, 668, "ObjectCreated"), (838, 881, "PutObject"), (1081, 1124, "ObjectCreated"),
         (1294, 1337, "PutObject"), (1537, 1580, "ObjectCreated"), (1750, 1793, "PutObject")]
for x1, x2, what in steps:
    arrow([(x1, row_y + row_h / 2), (x2, row_y + row_h / 2)])
    text((x1 + x2) / 2, row_y - 8, what, size=10.5, fill=INK, anchor="middle")
arrow([(753, row_y + row_h), (753, 1107), (881, 1107)])
text(745, 1082, "PutObject (invalid)", size=10.5, fill=INK, anchor="end")

for item in labels:
    x, y, lines, rot = item[:4]
    label(x, y, lines, rotate=rot, color=item[4] if len(item) > 4 else INK)

out.append("</svg>")

with open(sys.argv[1] if len(sys.argv) > 1 else "architecture.svg", "w", encoding="utf-8") as fh:
    fh.write("\n".join(out) + "\n")
