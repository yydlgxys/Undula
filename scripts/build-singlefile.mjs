// 将 web/ 内联为单文件 HTML，输出到项目上级目录
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.argv[2] || process.cwd())
const web = path.join(root, 'web')
let html = fs.readFileSync(path.join(web, 'index.html'), 'utf8')

// 内联样式
html = html.replace(/<link[^>]+href="([^"]+\.css)"[^>]*>/g, (m, href) => {
  const file = path.join(web, href)
  const css = fs.readFileSync(file, 'utf8')
  return '<style>\n/* ' + href + ' */\n' + css + '\n</style>'
})

// 内联脚本（保持原有顺序）
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
  const file = path.join(web, src)
  const js = fs.readFileSync(file, 'utf8')
  return '<script>\n/* ' + src + ' */\n' + js + '\n</script>'
})

const banner = '<!-- Undula · 单文件版：双击即可运行；首次使用请到「设置」选择服务器（本地/自建/公共） -->\n'
html = html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n' + banner)

const out = path.join(root, '..', 'undula.html')
fs.writeFileSync(out, html, 'utf8')
console.log('built', out, (fs.statSync(out).size / 1024).toFixed(1) + 'KB')
