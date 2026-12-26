# TeslaMate Dash propio + Planificador de carga y calibración BMS

[Read in English](README.md)

En esta carpeta dejo todo lo que uso para levantar mi versión de `teslamate-dash` con el planificador solar, el control de calibración BMS para baterías LFP, la barra inferior móvil y la automatización opcional con Home Assistant.

No incluye claves, tokens, IPs privadas ni datos de mi coche. Rellena tus valores usando `.env.example`.

## Qué incluye

- `docker-compose.dash.yml` : Bloque de servicio `dash` listo para añadir a tu `docker-compose.yml` de TeslaMate.
- `.env.example` : Variables de entorno y placeholders de entidades de Home Assistant.
- `econ/*.example.json` : Archivos JSON base para `./econ/` para que la interfaz arranque sin errores.
- `scripts/update_teslamate_solar.example.py` : Script cada 5 minutos para volcar datos de Home Assistant a `econ/solar.json`.
- `scripts/update_teslamate_economics.example.py` : Script cada hora para sacar totales de Postgres y precio de gasolina a `econ/economics.json`.
- `home-assistant/automations.example.yaml` : Webhook (`Accept` / `Pause` / `Resume` / `Cancel`) y guardia solar/tarifa cada 15 minutos con enfriamiento de 20 minutos.
- `AI_SETUP_PROMPT.md` : Prompt listo para copiar y pegar si quieres que un agente de IA descubra tus sensores y monte el stack contigo.

## Opción A: Solo el dashboard (5 minutos)

Si solo quieres la interfaz (Telemetría, Economía, Insights, vista móvil, mapa y resumen de viajes) sin conectar Home Assistant:

1. Clona la rama `areslab-prod` junto a tu stack de TeslaMate:
   ```bash
   git clone -b areslab-prod https://github.com/Aresitoo/teslamate-dash.git
   ```
2. Añade el servicio de `examples/docker-compose.dash.yml` a tu `docker-compose.yml` de TeslaMate (ajusta `build.context` a la carpeta clonada).
3. Crea `./econ/` junto a tu `docker-compose.yml` y copia los archivos base:
   ```bash
   mkdir -p ./econ
   cp examples/econ/bms_config.example.json ./econ/bms_config.json
   cp examples/econ/economics.example.json ./econ/economics.json
   cp examples/econ/solar.example.json ./econ/solar.json
   ```
4. Construye y levanta el contenedor:
   ```bash
   docker compose up -d --build dash
   ```
5. Abre `http://<ip-de-tu-servidor>:4001/` (o `http://<ip-de-tu-servidor>:4001/?view=charge` para ir directo al planificador).

En móvil tienes la barra inferior con `Dashboard`, `Charge` y `Map`. Puedes añadirla a la pantalla de inicio desde Chrome o Safari como PWA.

## Requisitos para la Opción B (Planificador completo)

La Opción A (solo dashboard) solo necesita **TeslaMate + Docker**.

Para la Opción B (planificación automática, pausar/reanudar según sol y tarifa, y calibración BMS), además necesitas:

- **Un cargador controlable desde Home Assistant** (por ejemplo V2C Trydan, Wallbox, OpenEVSE o similar) que exponga potencia de carga (`W`), pausar/reanudar y, si es posible, modo solar dinámico y amperios máximos. Sin esto, el planificador puede calcular propuestas pero no controlar la carga.
- **Una forma de cambiar el límite de carga del coche desde Home Assistant**, por ejemplo **Tesla BLE** (local y gratis, sin pagar API), Tesla Fleet API o Tessie. El estado del modo Centinela es opcional, pero mejora las estimaciones de descarga.
- **Sensores de red y producción solar en Home Assistant** (pinza de red + inversor solar + Solcast opcional).

## Opción B: Planificador completo + calibración BMS

Para tener previsión solar, cálculo de tarifa, control del cargador y guardia de importación, añade estos cuatro pasos:

1. **Copia y edita `.env`**
   ```bash
   cp examples/.env.example .env
   ```
   Rellena los datos de la base de datos de TeslaMate, la URL y el token de larga duración de Home Assistant, y tus entity IDs.

2. **Comprueba si tu pinza de red mide el cargador del coche**
   Si tu pinza principal (por ejemplo, un Shelly EM) no pasa por el magnetotérmico del EV, deja `HA_GRID_INCLUDES_EV=false`. Tanto el script como la automatización suman la potencia del cargador para ver la importación real.

3. **Programa los scripts en cron**
   ```cron
   */5 * * * * ENV_FILE=/opt/stacks/teslamate/.env /usr/bin/python3 /opt/stacks/teslamate/scripts/update_teslamate_solar.py
   15 * * * * ENV_FILE=/opt/stacks/teslamate/.env /usr/bin/python3 /opt/stacks/teslamate/scripts/update_teslamate_economics.py
   ```
   Ajusta el bloque de previsión en `update_teslamate_solar.example.py` a los atributos de tu integración de Solcast. Cada día dentro de `forecasts` usa este formato:
   ```json
   {
     "date": "2026-12-25",
     "day_name": "Fri",
     "kwh": 18.1,
     "peak_hours_kwh": 16.5,
     "condition": "sunny",
     "actual_kwh": 0
   }
   ```

4. **Añade las automatizaciones en Home Assistant**
   Copia `examples/home-assistant/automations.example.yaml` en tu `automations.yaml`, cambia cada `<REPLACE_...>` por tu entidad real y recarga automatizaciones. Configura `HA_WEBHOOK_URL` en el contenedor `dash` como `http://<ip-de-ha>:8123/api/webhook/teslamate_bms_schedule`.

## Cómo funciona la lógica del planificador

- **Calibración BMS al 100%:** Cuenta los días desde la última descarga profunda (`<= 20%`) y la última carga al `100%`. Al pedir `100%`, busca un día tras bajar cerca de `deep_soc_target` (`20%` por defecto), priorizando fines de semana o festivos nacionales (`P3` todo el día) con buen sol.
- **Cargas parciales (50% a 90%):** No aplica la penalización de descarga al `20%` y propone directamente la ventana solar/valle más cercana.
- **Ventana solar dinámica (`solarWindow`):** Usa cálculo NOAA de amanecer y atardecer (`amanecer + 2,5 h` hasta `atardecer - 30 min`) en lugar de horas fijas. Ajusta `latDeg` y `lonDeg` en `src/bms.go` a tu ubicación.
- **Arranque solar anticipado y continuación al día siguiente:** En Home Assistant, un plan parcial activo arranca antes si hay exportación clara (`< -1200 W`, o FV `> 1900 W` y exportación `< -800 W`) durante 5 minutos ese mismo día. Si llega el atardecer sin alcanzar `target_soc`, mueve el plan 1 día hacia delante para terminarlo a la mañana siguiente.
- **Guardia solar y de tarifa:** En `P1` y `P2` pausa si la importación real supera el umbral (`650 W` en `P1`, `900 W` en `P2`) o la producción cae por debajo de `600 W`. Reanuda al exportar con margen (`< -1200 W`, o FV `> 1900 W` con exportación `< -800 W`), respetando 20 minutos de enfriamiento para evitar arranques y paradas constantes.
- **Reinicio de límite al desenchufar:** Regla opcional en Home Assistant que devuelve el límite del coche al `50%` 15 segundos después de desenchufar (aún dentro del alcance BLE) si no hay ningún plan activo.
- **Festivos y tarifas de España:** Por defecto usa periodos 2.0TD (`P1`/`P2`/`P3`), festivos nacionales fijos y Viernes Santo. Si estás en otro país, ajusta `isSpanishHoliday()` y `daytimeGridRate()` en `src/bms.go`.
- **Protección contra sesiones abiertas huérfanas:** El Live Pane ignora cualquier fila de `charging_processes` con `end_date IS NULL` si ya existe una sesión posterior o si no hay datos en los últimos 30 minutos.
- **Asesor semanal (opcional):** Un cron ligero los domingos revisa la eficiencia AC real, el consumo base y la diferencia entre coste estimado y real (empieza 3 semanas en modo `suggest` antes de pasar a ajustes acotados `auto_safe`).

## Comprobación rápida

Después de arrancar `dash`, verifica que los cuatro endpoints respondan `HTTP 200`:

```bash
curl -sf http://127.0.0.1:4001/api/summary | head -c 200
curl -sf http://127.0.0.1:4001/api/economics | head -c 200
curl -sf 'http://127.0.0.1:4001/api/calibration?target_soc=60' | head -c 200
curl -sf http://127.0.0.1:4001/api/bms-live | head -c 200
```

## Montarlo con un asistente de IA

Si usas Claude, ChatGPT, OpenCode o Antigravity, abre [AI_SETUP_PROMPT.md](AI_SETUP_PROMPT.md) y pega el prompt en tu agente. Así podrá revisar tu `docker-compose.yml` y tus entidades de Home Assistant antes de generar la configuración.
