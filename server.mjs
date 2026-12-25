// Zero-install server for the bundled production UI. Only serve build assets.
import { createServer } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'

const root = new URL('./dist/', import.meta.url)
const types = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  woff: 'font/woff',
  woff2: 'font/woff2',
}
const assets = new Map()
for (const file of ['index.html', ...readdirSync(new URL('assets/', root)).map((f) => 'assets/' + f)]) {
  const mime = types[file.split('.').pop()]
  if (mime) assets.set('/' + file, { mime, data: readFileSync(new URL(file, root)) })
}
const server = createServer((req, res) => {
  const path = req.url.split('?')[0]
  const asset = assets.get(path === '/' ? '/index.html' : path)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; connect-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
  if (!asset) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': asset.mime, 'Cache-Control': 'no-store' })
  res.end(asset.data)
})
server.listen(4173, '127.0.0.1', () => console.log('ForkClock: http://127.0.0.1:4173'))
