# PDF 电子签章与水印工具 (`pdf-seal`)

针对 PDF 文件进行直观拖拽盖章/签名、公司名称与签章位置识别、跨页骑缝章及中文水印叠加，并导出新的 PDF 文件。同时提供命令行 (`CLI`)、网页端 (`Web UI`) 与 k3s 容器化部署支持。

## 功能特性

- **印章与签名库**：默认内置虚构演示印章 `示例公章`（`示例信息科技有限公司`），支持网页端/CLI 上传自定义 PNG/JPG 印章或手写签名（自动去白底并紧贴裁剪透明边距）。
- **直观拖拽签章**：支持从左侧印章库直接拖拽公章/签名到右侧 PDF 页面任意位置，支持画布上直接拖拽移动与右下角手柄缩放大小。
- **公司名称与签章位置识别（可选）**：
  - 自动发现 PDF 中的公司名称及常见签章锚点（`甲方（盖章）`、`签字处`、`公章` 等），也支持在界面/命令行手动指定公司名称重新查找。
- **骑缝章与中文 PDF 水印**：支持跨页骑缝章、全页平铺/居中中文水印（字号、角度、透明度、颜色、指定页码），导出时自动子集化字体。
- **访问密码保护**：支持通过 `PDF_SEAL_PASSWORD` 或 `--password` 开启全站密码锁屏与接口鉴权。

## 安装与运行

```bash
cd /Volumes/Extended/workspace/pdf-seal
.venv/bin/pip install -e .
```

### 启动网页端

```bash
.venv/bin/pdf-seal serve --port 8765 --password "your-password" --open
```

访问 `http://127.0.0.1:8765`。

### 命令行使用

```bash
# 查看印章库
.venv/bin/pdf-seal seals list

# 上传新印章或签名
.venv/bin/pdf-seal seals add ./my_seal.png --name "公司公章" --company "示例信息科技有限公司"

# 扫描 PDF 中的公司名称和签章位置
.venv/bin/pdf-seal inspect contract.pdf

# 自动匹配最后一页签章 + 添加平铺中文水印并导出
.venv/bin/pdf-seal stamp contract.pdf --auto --pages last --watermark "内部资料 严禁外传" -o contract_signed.pdf

# 为指定公司名称加盖指定印章 + 骑缝章
.venv/bin/pdf-seal stamp contract.pdf \
  --company 示例信息科技有限公司 \
  --seal demo_seal \
  --straddle-seal demo_seal \
  --watermark "仅供签约使用" \
  -o contract_signed.pdf
```

### Docker / k3s 部署（edge-production）

镜像由 GitHub Actions 自动构建并推送到 `ghcr.io/wyh/pdf-seal`，集群侧使用 Kustomize 部署并通过 Cloudflare Tunnel 接入（不配置 Ingress）：

```bash
# 1. 创建访问密码 Secret（namespace: ivy）
kubectl create secret generic pdf-seal-secret \
  -n ivy \
  --from-literal=PDF_SEAL_PASSWORD='your-strong-password'

# 2. 部署到 edge-production
kubectl apply -k .k8s/overlays/edge-production
```

详细说明见 [.k8s/README.md](.k8s/README.md)。
