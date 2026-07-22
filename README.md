# Tap Chess

Simon de memoria sobre un tablero de ajedrez 8×8.

**Live:** https://codersplug.github.io/TapChess/

## Gameplay

Un solo modo (estilo Simon):
1. El tablero muestra una secuencia de casillas doradas.
2. La nena las toca **en el mismo orden**.
3. Cada acierto **suma 1 casilla** a la secuencia.
4. Gana al completar una secuencia de largo **8**.
5. Si se equivoca, se repite la misma secuencia (sin castigo duro).

Tras ~3.5s sin tocar, pista visual sobre la próxima casilla.

## Infraestructura

- `phaserlab_daily_plays` — 5 jugadas/día (cuenta al tocar ▶)
- Cara del avatar compartido (`kid-avatar.js`) en el menú
