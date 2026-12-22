import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import WarehouseStation from './WarehouseStation.tsx'
import { AdminGate } from './components/AdminGate.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {location.pathname==='/warehouse'?<WarehouseStation/>:<AdminGate><App /></AdminGate>}
  </StrictMode>,
)
