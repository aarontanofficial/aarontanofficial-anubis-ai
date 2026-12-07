import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import Headquarters from './Headquarters';
import ProviderEvaluation from './ProviderEvaluation';
import './style.css';
import './desktop.css';

const params = new URLSearchParams(window.location.search);
const desktopMode = params.get('desktop') === '1' || (window as Window & {anubisDesktop?:{isDesktop?:boolean}}).anubisDesktop?.isDesktop === true;
const headquartersMode = params.get('hq') === '1';
const providerEvaluationMode = params.get('provider-test') === '1';
if (desktopMode) document.documentElement.classList.add('anubis-desktop-app');

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => undefined);
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{providerEvaluationMode ? <ProviderEvaluation /> : headquartersMode ? <Headquarters /> : <App />}</React.StrictMode>
);
