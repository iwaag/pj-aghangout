// aghangout: meet the project agents. The shell (shell/) owns the address,
// history, titles and focus; each destination is a feature (features/) or, until
// migrated, an existing view in a container of its own (design.md *Destinations*).
import './styles.css'
import './board.css'
import './tsukuroi.css'
import './cluster.css'
import './workerGate.css'
import './ui/shell.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import * as local from './local.ts'
import { App } from './shell/App.tsx'
import { startServices } from './shell/services.ts'

const root = document.getElementById('app')!

async function start() {
  local.forgetLook()
  await startServices()
  createRoot(root).render(<StrictMode><App /></StrictMode>)
}

void start().catch(e => { root.textContent = `aghangout could not start: ${(e as Error).message}` })
