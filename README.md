# Tap Chess

Simon de memoria sobre un tablero de ajedrez 8×8.

**Live:** https://codersplug.github.io/TapChess/

## Gameplay

Un solo modo (estilo Simon + caballo):
1. El tablero muestra una secuencia de casillas doradas.
2. Cada casilla nueva es un **salto de caballo legal** (L) desde la anterior.
3. La nena las toca **en el mismo orden**.
4. Cada acierto **suma 1 casilla** a la secuencia.
5. Gana al completar una secuencia de largo **8**.
6. Si se equivoca, se repite la misma secuencia (sin castigo duro).

Tras ~3.5s sin tocar, pista visual sobre la próxima casilla.

## Infraestructura

- `phaserlab_daily_plays` — 5 jugadas/día (cuenta al tocar ▶)
- Cara del avatar compartido (`kid-avatar.js`) en el menú
