# Travel mode (multi-currency trips)
Objective: plan, track live and review an international trip (base PEN, destination CLP, card billed in USD), separate from ant-expense tracking.
Branch: main (user-directed, as in pica-pica-mvp). Delivery: ask-on-risk. Test runner: Vitest (`pnpm ng test --watch=false`).

## Specs
- S1: New `trips/` feature, separate from expenses and insights: "no entra como gasto hormiga, es una feature a parte".
- S2: Single traveler: "no es necesario personas, ya que lo tomaré como yo solo gastando".
- S3: Exchanges (PEN→CLP and back) move cash between currencies and never count as spending.
- S4: Cash expenses in the destination currency are valued at the rate obtained when exchanging: "para el efectivo poner la tasa que me hicieron al cambiar" (weighted average of exchanges so far; market rate as fallback when nothing was exchanged).
- S5: Card expenses use the market rate at that moment for an estimated USD charge, then the user confirms the charged USD to compare: "para el crédito, la tasa internacional de ese momento y confirmar con los dólares que me cobraron para comparar".
- S6: The PEN equivalent is frozen when recorded (recomputed only when a card charge is confirmed), so later rate changes never alter totals.
- S7: Live rates fetched from the frontend (`open.er-api.com`), cached locally with a TTL, usable offline from the last cache.
- S8: Calculator: destination amount → PEN at market, PEN at cash rate, estimated USD; "Registrar como gasto" prefills the expense form.
- S9: Persist trips in IndexedDB with new stores; no backup/restore or cloud changes: "no es necesario agregar persistencia de datos para este caso (backup) pero sí indexeddb, crea nuevas tablas".
- S10: Dashboard: spent (PEN) vs budget, CLP cash left, card USD pending/confirmed; post-trip summary by category and payment method with the average cash rate.

## Tasks
- [x] T1 S1-S6,S9 trips domain + persistence (migration v2) + store — inline — RED (module missing) then 16 domain + 7 store specs green; Risk: item 1 (additive IndexedDB v2 migration, upgrade test keeps v1 data)
- [x] T2 S7-S8 rate source + calculator — inline — open.er-api.com checked: CORS *, has PEN/CLP; 2 h TTL, offline keeps last table
- [x] T3 S10 UI: create, dashboard, expense/exchange forms, summary, tab — inline — page specs green

## Log
- L1 (user, 2026-12-06, verbatim): "añade esta feature . /Users/robzuniga/Downloads/especificaci_n_feature_modo_viaje_multimoneda.md voya viajr a rica y me gustaria tener todo el control. analizapp uy dime quen otequdea claro"
- L2 (user, 2026-12-06, verbatim): "no, no entra como gasto hormniga, es una feature a parte.  no es necsairo personas, ya que lo tomare como yo solo gastando .  lo que pomdoes hcare es para el efcto poiner la tasa que me hcieiron al cambiar, y para el creidot, la tasa internacional de ese momento  y confirmar ocn los odlare sque me cobraron para comparar.  si claro, haz consultas desde el fronetned,.  mmmmm no es neceasiro agregar persistena de datos par este caso(bakcup) pero si indexeddb, crea nuevas tablas no problem, hoy viajo asi auq aupouremonos"
- L3 Out of scope today: per-category budget planning, card payment (PEN→USD) tracking, backup/cloud of trips. Traveling today, so the slice targets in-trip use.
- L4 (2026-12-06) Evidence: 393 tests green in UTC and America/Lima, lint + lint:verify clean, build OK (5 lazy trip chunks). Angular CLI needs Node >= 22.22: run with ~/.nvm/versions/node/v24.21.0/bin first in PATH. es-PE formats USD as "USD 14.99".
- L5 Next: push to deploy Pages (user decision); later backup/cloud of trips, per-category planning, card payment tracking.
- L6 (2026-12-06) Independent verifier: no blockers, S1-S7 and S9 pass. Its probes became regression tests (CLP rounding, record round-trip, invalid rate rejected); 396 tests green.
- L7 (user, 2026-12-06, verbatim): "algo que quisiera, e ne la calculadora, que permita selccionar si es pago en creidto para que tome la tasa internaiconal o es pagoen efectivo para que tome el cambio que fue cunado cambie de soles a pesos" -> S8 now: calculator has an Efectivo/Tarjeta selector; cash uses your exchange rate (market until one is recorded), card uses the market rate plus the USD estimate; one "Registrar gasto" button carries the chosen method.
- L8 (user, 2026-12-06, verbatim): "Yo creo que no debería sumar , porque el Presupuesto es del efectivo , corrígelo y pásalo a main pusheado." -> S10 now: the budget is a cash budget; `remaining` = budget - cash spent, card expenses never reduce it. Home shows "Presupuesto de efectivo" with a cash/card split under the total, and the card tile adds the card total in PEN. 399 tests green in UTC and America/Lima, lint + lint:verify clean, build OK.
