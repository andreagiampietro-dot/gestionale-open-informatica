import { createRouter, createWebHashHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: () => import('./views/Cruscotto.vue') },
    { path: '/clienti', component: () => import('./views/Clienti.vue') },
    { path: '/clienti/:id', component: () => import('./views/SchedaCliente.vue'), props: true },
    { path: '/analisi', component: () => import('./views/Analisi.vue') },
    { path: '/ricorrenti', component: () => import('./views/Ricorrenti.vue') },
    { path: '/commesse', component: () => import('./views/Commesse.vue') },
    { path: '/preventivi', component: () => import('./views/Preventivi.vue') },
    { path: '/preventivi/nuovo', component: () => import('./views/NuovoPreventivo.vue') },
    { path: '/preventivi/:id', component: () => import('./views/EditorPreventivo.vue'), props: true },
    { path: '/trattative', component: () => import('./views/Trattative.vue') },
    { path: '/scadenze', component: () => import('./views/Scadenze.vue') },
    { path: '/catalogo', component: () => import('./views/Catalogo.vue') },
    { path: '/bollette', component: () => import('./views/Bollette.vue') },
    { path: '/cassaforte', component: () => import('./views/Cassaforte.vue') },
    { path: '/backup', component: () => import('./views/Backup.vue') },
    { path: '/impostazioni', component: () => import('./views/Impostazioni.vue') },
  ],
  scrollBehavior: () => ({ top: 0 }),
})
