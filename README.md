# NetSpeed

浏览器直接测延迟、下载与上传。无需客户端、无登录、无数据库，测速数据只在本地容器内产生与消耗。

## 启动

```bash
docker compose up -d --build
```

访问 `http://localhost:8080`。

## 端口

```bash
PORT=9000 docker compose up -d --build
```

或复制 `.env.example` 为 `.env` 后修改 `PORT`。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/ping` | 延迟探测，`t` 为客户端时间戳 |
| GET | `/api/download` | 流式下载数据，客户端主动断开 |
| POST | `/api/upload` | 接收并丢弃上传数据，上限 1 GiB |
| GET | `/api/version` | 版本号 |
| GET | `/healthz` | 健康检查 |

## 配置

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8080` | 容器内监听端口，需在 1–65535 之间 |
