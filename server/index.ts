import { existsSync } from 'node:fs'
import { createApp } from './app.js'

if (existsSync('.env')) process.loadEnvFile()
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const {server} = createApp()
server.listen(port, host, () => console.log(`CallPilot listening on http://${host}:${port}`))
