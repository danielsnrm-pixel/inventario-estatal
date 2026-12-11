const base = require('../playwright.config.js');
module.exports = { ...base, testDir: '.', webServer: { ...base.webServer, command: 'python3 -m http.server 4173 --bind 127.0.0.1 --directory ../app' } };
