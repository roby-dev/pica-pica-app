import type { Routes } from '@angular/router';

export const tripsRoutes: Routes = [
  {
    path: 'trip',
    title: 'Viaje',
    loadComponent: () => import('./ui/pages/trip-home/trip-home.page').then((m) => m.TripHomePage),
  },
  {
    path: 'trip/expense',
    title: 'Gasto del viaje',
    loadComponent: () => import('./ui/pages/trip-expense/trip-expense.page').then((m) => m.TripExpensePage),
  },
  {
    path: 'trip/exchange',
    title: 'Cambio de moneda',
    loadComponent: () => import('./ui/pages/trip-exchange/trip-exchange.page').then((m) => m.TripExchangePage),
  },
  {
    path: 'trip/calculator',
    title: 'Calculadora',
    loadComponent: () =>
      import('./ui/pages/trip-calculator/trip-calculator.page').then((m) => m.TripCalculatorPage),
  },
  {
    path: 'trip/:id',
    title: 'Resumen del viaje',
    loadComponent: () => import('./ui/pages/trip-summary/trip-summary.page').then((m) => m.TripSummaryPage),
  },
];
