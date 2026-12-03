# k3s `edge-production` 部署说明

本目录使用 Kustomize 管理，面向 `edge-production` 环境（namespace: `ivy`）。

网页端采用**纯浏览器本地处理**（PDF 解析、渲染、印章抠图/存储与导出全部在用户本机浏览器完成，服务端仅作为静态资源分发，不保存用户 PDF 或印章），因此**无需 PVC，也无需配置密码 Secret**，直接通过 Cloudflare Tunnel 转发即可。

## 一键部署

```bash
kubectl apply -k .k8s/overlays/edge-production
kubectl rollout status deployment/pdf-seal -n ivy
```

> 可选：如果希望给站点增加一层访问密码，再按需创建 `pdf-seal-secret`（见 [secret.example.yaml](secret.example.yaml)），无需密码则可直接忽略。

## 配置 Cloudflare Tunnel

在 Cloudflare Zero Trust Tunnel 的 Public Hostname 中指向集群内 Service：

- **Type**: `HTTP`
- **URL**: `pdf-seal.ivy.svc.cluster.local:80`
