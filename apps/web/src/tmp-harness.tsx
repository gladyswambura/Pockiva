import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import './index.css'
import { SavingsScreen } from '@/screens/SavingsScreen'

createRoot(document.getElementById('root')!).render(
  <MemoryRouter><SavingsScreen /></MemoryRouter>
)
