# Tap Chess

Simon de memoria sobre un tablero de ajedrez 8×8.

**Live:** https://codersplug.github.io/TapChess/

## Gameplay

Un solo modo (estilo Simon + piezas):
1. El tablero muestra una secuencia de casillas.
2. Cada salto es un movimiento legal de **torre**, **alfil** o **caballo**.
3. Se muestra la **pieza** de ese salto (badge + icono en la casilla).
4. La nena toca **el mismo orden**.
5. Cada acierto **suma 1 casilla**; gana al llegar a largo **8**.
6. Si se equivoca, se repite la misma secuencia.

Torre/alfil: pasos cortos (1–2). Caballo: salto en L.

## Infraestructura

- `phaserlab_daily_plays` — 5 jugadas/día (cuenta al tocar ▶)
- Cara del avatar compartido (`kid-avatar.js`) en el menú
