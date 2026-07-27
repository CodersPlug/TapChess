# Tap Chess

Simon de memoria sobre un tablero de ajedrez 8×8.

**Live:** https://codersplug.github.io/TapChess/

## Gameplay

Un solo modo (estilo Simon):
1. Al empezar, se elige **una pieza** (torre, alfil o caballo) para toda la partida.
2. Cada casilla nueva es un movimiento **legal de esa pieza** (nunca cambia a mitad de camino).
3. La nena mira la secuencia y toca **el mismo orden**.
4. Cada acierto suma 1 casilla; gana al llegar a largo **8**.
5. Si se equivoca, se repite la misma secuencia.

Torre/alfil: pasos cortos (1–2). Caballo: salto en L.

## Infraestructura

- `phaserlab_daily_plays` — 5 jugadas/día (cuenta al tocar ▶)
- Cara del avatar compartido (`kid-avatar.js`) en el menú
