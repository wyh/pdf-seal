# k3s `edge-production` 部署说明

本目录使用 Kustomize 管理，面向 `edge-production` 环境（namespace: `ivy`）。不配置 Ingress，直接通过 Cloudflare Tunnel 转发到集群内 `Service`。

## 1. 创建访问密码 Secret（首次部署）

方式一（推荐，不落盘）：

```bash
kubectl create secret generic pdf-seal-secret \
  -n ivy \
  --from-literal=PDF_SEAL_PASSWORD='你的强密码' \
  --dry-run=client -o yaml | kubectl apply -f -
```

方式二（从示例文件创建，注意 `secret.yaml` 已被 `.gitignore` 忽略）：

```bash
cp .k8s/overlays/edge-production/secret.example.yaml .k8s/overlays/edge-production/secret.yaml
# 修改 secret.yaml 中的密码
kubectl apply -n ivy -f .k8s/overlays/edge-production/secret.yaml
```

## 2. 部署服务

```bash
kubectl apply -k .k8s/overlays/edge-production
kubectl rollout status deployment/pdf-seal -n ivy
```

> 若 GitHub Packages 中的 `ghcr.io/wyh/pdf-seal` 设为私有，请提前在 `ivy` 命名空间创建 `imagePullSecrets` 或将该 Package 设为 Public。

## 3. 配置 Cloudflare Tunnel

在 Cloudflare Zero Trust Tunnel 的 Public Hostname 中指向集群内 Service：

- **Type**: `HTTP`
- **URL**: `pdf-seal.ivy.svc.cluster.local:80`（同一 `ivy` 命名空间内也可写 `pdf-seal:80`）
