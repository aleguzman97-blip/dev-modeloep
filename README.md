# Exploration Hub · V6.6 Consolidada
Plataforma de priorización tecnológica — Empresas Polar · DIENN · Tech Disruption Q2.

## Requisitos de base de datos
- Migración `22-consolidacion-v6.sql` (ya instalada).
- Migración consolidada `23-paquete-consolidado-v6.5.sql`.

## Cambios consolidados en V6.6
- **Matriz de tendencias sin publicación manual:** cada calificación (escala 0–3) se guarda y activa automáticamente para resultados, registrando el historial completo del cambio en `trend_history` y `audit_log`.
- **Fundamento opcional:** ninguna evaluación (tendencias, categorías, mitigaciones, amenazas, aplicaciones, escenarios, potencial estratégico ni configuración del modelo) bloquea el autoguardado por falta de fundamento.
- **Destildar categorías:** en *¿Dónde puede generar impacto?* se puede desmarcar una opción o usar *Limpiar* para volver a *No evaluado*.
- **Fichas:** exclusión de *Consideraciones técnicas*; creación de nuevas fichas (`+ Nueva ficha`), archivado reversible por Dirección Técnica/DIENN y reinicio de respuestas exclusivo para usuario maestro.
- **Economía:** suma automática de escenarios seleccionados por iniciativa sin paso intermedio de consolidación.
- **Usuarios:** casilla de selección masiva *Marcar / desmarcar todas las fichas*.
