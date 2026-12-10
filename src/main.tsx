import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import './ui/app.css'

const root = document.getElementById('root')
if (!root) throw new Error('游戏界面无法加载。')
createRoot(root).render(<App />)
