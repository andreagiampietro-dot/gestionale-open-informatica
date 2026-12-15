import { createRouter, createWebHashHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: () => import('./views/Cruscotto.vue') },
    { path: '/clienti', component: () => import('./views/Clienti.vue') },
    { path: '/clienti/:id', component: () => import('./views/SchedaCliente.vue'), props: true },
    { path: '/trattative', component: () => import('./views/Trattative.vue') },
    { path: '/scadenze', component: () => import('./views/Scadenze.vue') },
    { path: '/catalogo', component: () => import('./views/Catalogo.vue') },
    { path: '/cassaforte', component: () => import('./views/Cassaforte.vue') },
    { path: '/impostazioni', component: () => import('./views/Impostazioni.vue') },
  ],
  scrollBehavior: () => ({ top: 0 }),
})
