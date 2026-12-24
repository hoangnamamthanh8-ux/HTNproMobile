import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {MobileCompanion} from './components/MobileCompanion.tsx';
import './index.css';

const isMobileMode = new URLSearchParams(window.location.search).get('mode') === 'mobile';

createRoot(document.getElementById('root')!).render(
  isMobileMode ? <MobileCompanion /> : <App />
);
