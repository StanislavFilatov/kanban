const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = __dirname;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json'
};

function serveFile(filePath, res) {
    const extname = path.extname(filePath);
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';
    fs.readFile(filePath, (err, content) => {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Файл не найден');
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content);
        }
    });
}

const server = http.createServer((req, res) => {
    let filePath = req.url === '/' ? 'index.html' : req.url.substring(1);
    let fullPath = path.join(ROOT_DIR, filePath);
    if (!fs.existsSync(fullPath) && filePath !== 'index.html') {
        fullPath = path.join(DATA_DIR, filePath);
    }
    serveFile(fullPath, res);
});

server.listen(PORT, () => {
    console.log(`🚀 Сервер статики запущен на http://localhost:${PORT}`);
    console.log(`📁 Корневая папка: ${ROOT_DIR}`);
});