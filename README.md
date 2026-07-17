# Tap Chess

Pop-It de reacción sobre un tablero de ajedrez 8×8. Tocá las casillas que brillan.

**Live:** https://codersplug.github.io/TapChess/

## Gameplay

Solo reacción (sin captura ni corona):
1. Se prenden casillas doradas con ✨
2. Tocás las que brillan
3. Completás el nivel → celebración

### 3 niveles

| Nivel | Color | Modo |
|---|---|---|
| 1 | Verde | 1 casilla a la vez (10 taps) |
| 2 | Naranja | 2–3 a la vez (8 oleadas) |
| 3 | Rojo | Secuencia en orden (tipo Simon, 5 rondas) |

Tras ~3s sin tocar, pista visual (pulso + 👆 / ⬇️) sobre lo que falta.

## Infraestructura

- `phaserlab_daily_plays` — 5 jugadas/día compartidas (cuenta al empezar un nivel)
- Phaser 3 CDN, JS vanilla, gráficos procedurales

## Deploy

```bash
git add . && git commit -m "description" && git push
```
