/*
 * main.js — Projectile motion page logic, same layout as the wagon loop: fixed
 * scene (no zoom or pan; the frame is fitted to the trajectory and rescales
 * only when a parameter changes, or to the hoop in game mode), launch column of
 * height h₀ with its dimension line, launch angle θ, predicted path, traveled
 * trace, h_max level and range d, the projectile with P / ΣF / v / a and the
 * velocity components u, v (every arrow can be shown or hidden). The free space
 * of the canvas holds the free-body diagram (the same arrows with their values)
 * and the energy bars (E_c, E_p, E_m), plus the legend. Transport (rewound to
 * t = 0 shortly after the landing, or replayed in a loop), compact parameters
 * (‖v₀‖, θ, h₀, g), live formulas in the course notation (u₀/v₀ horizontal/
 * vertical initial velocity, MRU / MRUA) and one tabbed time graph.
 * Classic script (works via file://); reads the globals of calcul.js,
 * canvas_draw.js, scene_overlays.js and graph_plot.js. Fixed mass m = 1 kg.
 */
(() => {
    const calc = globalThis.projectile_calcul;
    const draw = globalThis.canvas_draw;
    const graph = globalThis.canvas_graph;
    const overlay = globalThis.scene_overlays;
    const { isDark, inkColor, syncCanvasSize } = overlay;

    const strings = {
        page_title: { fr: "Tir parabolique", en: "Projectile motion" },
        assumption: {
            fr: "Hypothèses : projectile = point matériel de masse m = 1 kg lancé depuis la hauteur h₀ = y₀ (x₀ = 0) avec la vitesse ‖v₀‖ sous l'angle θ ; champ de pesanteur uniforme, frottements de l'air négligés, axe y vers le haut. Mouvement horizontal = MRU, mouvement vertical = MRUA. La seule force appliquée est le poids P = m g ; la simulation s'arrête quand le projectile touche le sol (y = 0). Énergie potentielle comptée depuis le sol.",
            en: "Assumptions: projectile = point mass m = 1 kg launched from height h₀ = y₀ (x₀ = 0) with speed ‖v₀‖ at angle θ; uniform gravity field, air resistance neglected, y axis pointing up. Horizontal motion = uniform (MRU), vertical = uniformly accelerated (MRUA). The only applied force is the weight P = m g; the simulation stops when the projectile reaches the ground (y = 0). Potential energy measured from the ground.",
        },
        controls_title: { fr: "Paramètres", en: "Parameters" },
        graphs_title: { fr: "Graphe", en: "Graph" },
        graph_positions: { fr: "Positions x, y (m)", en: "Positions x, y (m)" },
        graph_velocities: { fr: "Vitesses u, v (m/s)", en: "Velocities u, v (m/s)" },
        graph_accelerations: { fr: "Accélérations aₓ, a_y (m/s²)", en: "Accelerations aₓ, a_y (m/s²)" },
        graph_energy: { fr: "Énergies E_c, E_p, E_m (J)", en: "Energies E_c, E_p, E_m (J)" },
        play: { fr: "Lancer", en: "Play" },
        pause: { fr: "Pause", en: "Pause" },
        reset: { fr: "⟲", en: "⟲" },
        reset_hint: { fr: "Revenir à t = 0", en: "Back to t = 0" },
        step_back: { fr: "−0,1 s", en: "−0.1 s" },
        step_forward: { fr: "+0,1 s", en: "+0.1 s" },
        loop: { fr: "↻", en: "↻" },
        loop_hint: { fr: "Rejouer en boucle", en: "Replay in a loop" },
        initial_speed: { fr: "Vitesse initiale ‖v₀‖", en: "Initial speed ‖v₀‖" },
        launch_angle_degrees: { fr: "Angle de tir θ", en: "Launch angle θ" },
        initial_height: { fr: "Hauteur initiale h₀ = y₀", en: "Initial height h₀ = y₀" },
        gravity: { fr: "Pesanteur g", en: "Gravity g" },
        legend_weight: { fr: "Poids P", en: "Weight P" },
        legend_velocity: { fr: "Vitesse v", en: "Velocity v" },
        legend_acceleration: { fr: "Accélération a", en: "Acceleration a" },
        legend_force: { fr: "Résultante ΣF", en: "Net force ΣF" },
        legend_parts: { fr: "Composantes", en: "Components" },
        fbd_title: { fr: "Bilan des forces", en: "Free-body diagram" },
        energy_title: { fr: "Énergie", en: "Energy" },
        vectors_title: { fr: "Flèches affichées", en: "Arrows shown" },
        vector_weight: { fr: "P", en: "P" },
        vector_net: { fr: "ΣF", en: "ΣF" },
        vector_velocity: { fr: "v", en: "v" },
        vector_acceleration: { fr: "a", en: "a" },
        vector_velocity_parts: { fr: "u, v", en: "u, v" },
        formula_u0: { fr: "Vitesse initiale horizontale", en: "Initial horizontal velocity" },
        formula_v0: { fr: "Vitesse initiale verticale", en: "Initial vertical velocity" },
        formula_x: { fr: "Position horizontale", en: "Horizontal position" },
        formula_y: { fr: "Position verticale", en: "Vertical position" },
        formula_u: { fr: "Vitesse horizontale (MRU)", en: "Horizontal velocity (MRU)" },
        formula_v: { fr: "Vitesse verticale (MRUA)", en: "Vertical velocity (MRUA)" },
        formula_a: { fr: "Accélération", en: "Acceleration" },
        formula_a_note: { fr: "MRU horizontal · MRUA vertical", en: "horizontal MRU · vertical MRUA" },
        formula_weight: { fr: "Poids", en: "Weight" },
        formula_energy: { fr: "Énergie mécanique", en: "Mechanical energy" },
        formula_flight_time: { fr: "Temps de vol", en: "Flight time" },
        formula_max_height: { fr: "Hauteur maximale", en: "Maximum height" },
        formula_range: { fr: "Portée", en: "Range" },
    };

    const parameter_config = [
        { key: "initial_speed", min: 0, max: 40, step: 0.5, unit: "m/s" },
        { key: "launch_angle_degrees", min: -90, max: 90, step: 1, unit: "°" },
        { key: "initial_height", min: 0, max: 30, step: 0.5, unit: "m" },
        { key: "gravity", min: 1, max: 25, step: 0.01, unit: "m/s²" },
    ];
    const parameters = {
        initial_speed: 15,
        launch_angle_degrees: 60,
        initial_height: 0,
        gravity: 9.81,
    };
    const GRAPHS = [
        { key: "positions", label: "x, y" },
        { key: "velocities", label: "u, v" },
        { key: "accelerations", label: "a" },
        { key: "energy", label: "E" },
    ];

    const PROJECTILE_MASS = 1;
    const SPEED_OPTIONS = [0.5, 1, 2, 4];
    const TIME_STEP = 0.1;
    const END_HOLD_MILLISECONDS = 800;
    const PATH_SAMPLES = 120;
    const GRAPH_SAMPLES = 120;
    const VECTORS = ["weight", "net", "velocity", "acceleration", "velocity_parts"];
    const FRAME_MARGIN = 0.1;
    const MINIMUM_SPAN = 2;
    const ARROW_LENGTH_RATIO = 0.12;
    const BALL_RADIUS = 7;
    const WEIGHT_COLOR = "#d32f2f";
    const TRACE_COLOR = "#1976d2";
    const LEVEL_COLOR = "#00897b";
    const KINETIC_COLOR = "#1976d2";
    const POTENTIAL_COLOR = "#00897b";
    const MECHANICAL_COLOR = "#78909c";

    const canvas = document.getElementById("simulation_canvas");
    const context = canvas.getContext("2d");
    const number_formatters = {
        fr: new Intl.NumberFormat("fr-BE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        en: new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    };

    let current_language = localStorage.getItem("simulator_language") || "fr";
    let simulation_time = 0;
    let is_playing = false;
    let playback_speed = 1;
    let last_frame_timestamp = null;
    let rewind_timestamp = null;
    let is_looping = false;
    let current_graph = "positions";
    let graph_series = null;
    let max_speed = 1;
    let ui_scale = 1;
    const shown = { weight: true, net: false, velocity: true, acceleration: true, velocity_parts: false };

    /* formatNumber: locale-aware number with 2 decimals (comma in FR, dot in EN),
       true minus sign, no "−0,00" */
    function formatNumber(value) {
        const rounded = Math.abs(value) < 0.005 ? 0 : value;
        return number_formatters[current_language].format(rounded).replace("-", "−");
    }

    /* formatOperand: like formatNumber, but negative values are parenthesized so
       substitutions like (−6,34)² stay unambiguous */
    function formatOperand(value) {
        return value <= -0.005 ? `(${formatNumber(value)})` : formatNumber(value);
    }

    /* font: canvas font scaled with the canvas size (ui_scale) */
    function font(size, style = "") {
        return overlay.font(ui_scale, size, style);
    }

    /* vector: shared arrow drawing with label font and stroke scaled like the scene */
    function vector(start_x, start_y, delta_x, delta_y, options) {
        draw.drawVector(context, start_x, start_y, delta_x, delta_y, {
            font: font(13, "bold"),
            ...options,
            line_width: (options.line_width ?? 2.5) * ui_scale,
        });
    }

    /* isGameMode: game mode hides everything that gives the answer away */
    function isGameMode() {
        /* Game mode hook — remove together with game.js */
        return document.body.classList.contains("game-mode");
    }

    /* launchAngle: current launch angle in radians */
    function launchAngle() {
        return calc.degToRad(parameters.launch_angle_degrees);
    }

    /* totalFlightTime: flight time for the current parameters (0 when the launch is degenerate) */
    function totalFlightTime() {
        return calc.flightTime(parameters.initial_height, parameters.initial_speed, launchAngle(), parameters.gravity);
    }

    /* stateAt: position, velocity and energies of the projectile at a time */
    function stateAt(time) {
        const angle = launchAngle();
        const { initial_speed, initial_height, gravity } = parameters;
        const velocity_x = calc.velocityX(initial_speed, angle);
        const velocity_y = calc.velocityY(initial_speed, angle, gravity, time);
        const y = calc.positionY(initial_height, initial_speed, angle, gravity, time);
        const speed = calc.speedMagnitude(velocity_x, velocity_y);
        return {
            time,
            x: calc.positionX(initial_speed, angle, time),
            y,
            velocity_x,
            velocity_y,
            speed,
            energy: calc.energies(PROJECTILE_MASS, gravity, y, speed),
        };
    }

    /* rebuild: arrow scale and graph series for the current parameters */
    function rebuild() {
        const total_time = totalFlightTime();
        max_speed = Math.max(stateAt(0).speed, stateAt(total_time).speed, 1e-9);
        graph_series = buildGraphSeries(total_time);
        document.getElementById("timeline").max = Math.max(total_time, 0.01);
        simulation_time = Math.min(simulation_time, total_time);
    }

    /* sceneFrame: world frame (m) fitted to the whole trajectory — or, in game
       mode, to the hoop and the launch point, so the frame never hints at the
       range — with a margin and a minimum size */
    function sceneFrame() {
        const angle = launchAngle();
        const { initial_speed, initial_height, gravity } = parameters;
        let right = calc.horizontalRange(initial_height, initial_speed, angle, gravity);
        let top = calc.maxHeight(initial_height, initial_speed, angle, gravity);
        /* Game mode hook — remove together with game.js */
        const game_extent = typeof globalThis.projectile_game_view_extent === "function" ? globalThis.projectile_game_view_extent() : null;
        if (game_extent !== null) {
            right = game_extent.right;
            top = Math.max(game_extent.top, initial_height);
        }
        const span = Math.max(right, top, MINIMUM_SPAN);
        return {
            left: -FRAME_MARGIN * span,
            right: Math.max(right, MINIMUM_SPAN / 2) + FRAME_MARGIN * span,
            bottom: -0.15 * span,
            top: Math.max(top, MINIMUM_SPAN / 2) + FRAME_MARGIN * span,
            span,
        };
    }

    /* drawVectors: the arrows ticked in the panel, from one point; forces per
       unit mass (y up) scaled to pixels, the velocity with its own scale. P, ΣF
       and a are equal here, so ΣF and a are shifted sideways to stay readable */
    function drawVectors(center_x, center_y, state, force_scale, velocity_scale, ink) {
        const gravity = parameters.gravity;
        const shift = 8 * ui_scale;
        if (shown.velocity_parts) {
            vector(center_x, center_y, state.velocity_x * velocity_scale, 0, { color: ink, dash: [5, 4], line_width: 1.6, label: "u" });
            vector(center_x, center_y, 0, -state.velocity_y * velocity_scale, { color: ink, dash: [5, 4], line_width: 1.6, label: "v" });
        }
        if (shown.weight) {
            vector(center_x, center_y, 0, gravity * force_scale, { color: WEIGHT_COLOR, label: "P" });
        }
        if (shown.net) {
            vector(center_x - shift, center_y, 0, gravity * force_scale, { color: ink, line_width: 4, label: "ΣF" });
        }
        if (shown.acceleration) {
            vector(center_x + shift, center_y, 0, gravity * force_scale, { color: ink, dash: [2, 4], line_width: 2, label: "a" });
        }
        if (shown.velocity) {
            vector(center_x, center_y, state.velocity_x * velocity_scale, -state.velocity_y * velocity_scale, { color: ink, dash: [7, 5], line_width: 2, label: "v" });
        }
    }

    /* tracePath: polyline through the projectile positions between two times */
    function tracePath(transform, start_time, end_time) {
        context.beginPath();
        const count = Math.max(Math.ceil(PATH_SAMPLES * (end_time - start_time) / Math.max(totalFlightTime(), 1e-9)), 1);
        for (let i = 0; i <= count; i++) {
            const state = stateAt(start_time + (end_time - start_time) * i / count);
            const screen_x = transform.toScreenX(state.x);
            const screen_y = transform.toScreenY(state.y);
            if (i === 0) {
                context.moveTo(screen_x, screen_y);
            } else {
                context.lineTo(screen_x, screen_y);
            }
        }
    }

    /* drawLaunchColumn: hatched column under the launch point, of height h₀ */
    function drawLaunchColumn(transform, frame) {
        const height = parameters.initial_height;
        if (height <= 0) {
            return;
        }
        const half_width = 0.025 * frame.span * transform.pixels_per_meter;
        const center_x = transform.toScreenX(0);
        const bottom = transform.toScreenY(0);
        const top = transform.toScreenY(height);
        context.save();
        context.beginPath();
        context.rect(center_x - half_width, top, 2 * half_width, bottom - top);
        context.fillStyle = isDark() ? "rgba(161, 136, 127, 0.16)" : "rgba(141, 110, 99, 0.12)";
        context.fill();
        context.strokeStyle = isDark() ? "#a1887f" : "#8d6e63";
        context.lineWidth = 1.5;
        context.stroke();
        context.clip();
        context.strokeStyle = isDark() ? "rgba(161, 136, 127, 0.3)" : "rgba(141, 110, 99, 0.24)";
        context.lineWidth = 1;
        context.beginPath();
        for (let offset = top - 2 * half_width; offset < bottom; offset += 10) {
            context.moveTo(center_x - half_width, offset + 2 * half_width);
            context.lineTo(center_x + half_width, offset);
        }
        context.stroke();
        context.restore();
    }

    /* drawLaunchAngle: arc and label θ between the horizontal and the launch direction */
    function drawLaunchAngle(transform) {
        const angle = launchAngle();
        const launch_x = transform.toScreenX(0);
        const launch_y = transform.toScreenY(parameters.initial_height);
        const radius = 30 * ui_scale;
        context.save();
        context.strokeStyle = TRACE_COLOR;
        context.fillStyle = TRACE_COLOR;
        context.lineWidth = 1.5;
        context.setLineDash([4, 4]);
        context.beginPath();
        context.moveTo(launch_x, launch_y);
        context.lineTo(launch_x + 1.6 * radius, launch_y);
        context.stroke();
        context.setLineDash([]);
        context.beginPath();
        context.arc(launch_x, launch_y, radius, Math.min(-angle, 0), Math.max(-angle, 0));
        context.stroke();
        context.font = font(13, "italic bold");
        context.textAlign = "left";
        context.textBaseline = "middle";
        context.fillText("θ", launch_x + (radius + 8 * ui_scale) * Math.cos(angle / 2), launch_y - (radius + 8 * ui_scale) * Math.sin(angle / 2));
        context.restore();
    }

    /* drawMaximumHeight: dashed h_max level with its value */
    function drawMaximumHeight(transform, frame) {
        const peak = calc.maxHeight(parameters.initial_height, parameters.initial_speed, launchAngle(), parameters.gravity);
        if (peak <= 0) {
            return;
        }
        const level_y = transform.toScreenY(peak);
        context.save();
        context.strokeStyle = LEVEL_COLOR;
        context.fillStyle = LEVEL_COLOR;
        context.lineWidth = 1.4;
        context.setLineDash([7, 6]);
        context.beginPath();
        context.moveTo(transform.toScreenX(0.02 * frame.span), level_y);
        context.lineTo(transform.toScreenX(frame.right - 0.5 * FRAME_MARGIN * frame.span), level_y);
        context.stroke();
        context.setLineDash([]);
        context.font = font(12, "bold");
        context.textAlign = "left";
        context.textBaseline = "bottom";
        context.fillText(`h_max = ${formatNumber(peak)} m`, transform.toScreenX(0.06 * frame.span), level_y - 4);
        context.restore();
    }

    /* drawRange: landing marker and the range d along the ground */
    function drawRange(transform) {
        const range = calc.horizontalRange(parameters.initial_height, parameters.initial_speed, launchAngle(), parameters.gravity);
        if (range <= 0) {
            return;
        }
        const ground_y = transform.toScreenY(0);
        const start_x = transform.toScreenX(0);
        const end_x = transform.toScreenX(range);
        const ink = inkColor();
        context.save();
        context.strokeStyle = ink;
        context.fillStyle = ink;
        context.lineWidth = 1.2;
        const offset = 14 * ui_scale;
        context.beginPath();
        context.moveTo(start_x, ground_y + offset);
        context.lineTo(end_x, ground_y + offset);
        context.moveTo(end_x, ground_y + offset - 6);
        context.lineTo(end_x, ground_y + offset + 6);
        context.moveTo(start_x, ground_y + offset - 6);
        context.lineTo(start_x, ground_y + offset + 6);
        context.stroke();
        context.font = font(12, "italic bold");
        context.textAlign = "center";
        context.textBaseline = "top";
        context.fillText(`d = ${formatNumber(range)} m`, (start_x + end_x) / 2, ground_y + offset + 3);
        context.beginPath();
        context.arc(end_x, ground_y, 4 * ui_scale, 0, 2 * Math.PI);
        context.fill();
        context.restore();
    }

    /* drawFreeBodyBox: the projectile alone with the arrows ticked in the panel
       and their values (m = 1 kg, so forces per unit mass equal forces) */
    function drawFreeBodyBox(box, ink, state) {
        const weight = calc.weightForce(PROJECTILE_MASS, parameters.gravity);
        const lines = [];
        if (shown.weight) {
            lines.push({ content: `P = m g = ${formatNumber(weight)} N`, color: WEIGHT_COLOR });
        }
        if (shown.net) {
            lines.push({ content: `ΣF = P = ${formatNumber(weight)} N`, color: ink });
        }
        if (shown.acceleration) {
            lines.push({ content: `a = g = ${formatNumber(parameters.gravity)} m/s²`, color: ink });
        }
        if (shown.velocity) {
            lines.push({ content: `v = ${formatNumber(state.speed)} m/s`, color: ink });
        }
        if (shown.velocity_parts) {
            lines.push({ content: `u = ${formatNumber(state.velocity_x)}   v = ${formatNumber(state.velocity_y)} m/s`, color: ink });
        }
        overlay.drawFreeBodyCard(context, ui_scale, box, {
            title: strings.fbd_title[current_language],
            lines,
            ink,
            body_color: TRACE_COLOR,
            body_stroke: "#ffffff",
            drawArrows: (center_x, center_y, length) => drawVectors(center_x, center_y, state, length / parameters.gravity, length / max_speed, ink),
        });
    }

    /* drawEnergyBox: bars of E_c, E_p and E_m (scale: the constant E_m) */
    function drawEnergyBox(box, ink, state) {
        const energy = state.energy;
        const reference = Math.max(energy.mechanical, 1e-9);
        overlay.drawEnergyCard(context, ui_scale, box, {
            title: strings.energy_title[current_language],
            bars: [
                { label: "E_c", value: energy.kinetic, color: KINETIC_COLOR },
                { label: "E_p", value: energy.potential, color: POTENTIAL_COLOR },
                { label: "E_m", value: energy.mechanical, color: MECHANICAL_COLOR },
            ],
            reference,
            format: (value) => `${formatNumber(value)} J`,
            ink,
        });
    }

    /* drawLegend: vector color convention along the bottom edge */
    function drawLegend(ink) {
        const items = [
            { key: "legend_weight", color: WEIGHT_COLOR, dash: [], width: 3 },
            { key: "legend_velocity", color: ink, dash: [6, 4], width: 2 },
            { key: "legend_acceleration", color: ink, dash: [2, 3], width: 2 },
            { key: "legend_force", color: ink, dash: [], width: 5 },
        ].filter((item) => item.key !== "legend_force" || shown.net);
        if (shown.velocity_parts) {
            items.push({ key: "legend_parts", color: ink, dash: [5, 4], width: 1.6 });
        }
        overlay.drawLegend(context, ui_scale, items.map((item) => ({
            ...item,
            label: strings[item.key][current_language],
            short_label: strings[item.key][current_language].split(" ").pop(),
        })), ink);
    }

    /* drawScene: whole scene for the state at the current time */
    function drawScene(time) {
        const ink = inkColor();
        const state = stateAt(time);
        const total_time = totalFlightTime();
        ui_scale = overlay.uiScale(canvas.width, canvas.height);
        const frame = sceneFrame();
        const { transform, boxes } = overlay.layoutScene(canvas.width, canvas.height, ui_scale, frame);
        const game_mode = isGameMode();

        context.clearRect(0, 0, canvas.width, canvas.height);
        draw.drawGrid(context, transform.toScreenX, transform.toScreenY, transform.bounds, { font: font(11) });
        overlay.drawGround(context, transform.toScreenY(0));
        drawLaunchColumn(transform, frame);
        overlay.drawDimension(context, ui_scale, transform.toScreenX(-0.05 * frame.span), transform.toScreenY(0), transform.toScreenY(parameters.initial_height), `h₀ = ${formatNumber(parameters.initial_height)} m`, ink, -1);
        drawLaunchAngle(transform);
        if (!game_mode) {
            drawMaximumHeight(transform, frame);
            drawRange(transform);
            context.save();
            context.strokeStyle = "rgba(120, 130, 145, 0.6)";
            context.lineWidth = 1.5;
            context.setLineDash([6, 6]);
            tracePath(transform, 0, total_time);
            context.stroke();
            context.restore();
        }
        context.save();
        context.strokeStyle = TRACE_COLOR;
        context.globalAlpha = 0.7;
        context.lineWidth = 2.4;
        context.lineCap = "round";
        tracePath(transform, 0, time);
        context.stroke();
        context.restore();
        drawFreeBodyBox(boxes.free_body, ink, state);
        drawEnergyBox(boxes.energy, ink, state);
        drawLegend(ink);

        const ball_x = transform.toScreenX(state.x);
        const ball_y = transform.toScreenY(state.y);
        const reference_length = ARROW_LENGTH_RATIO * frame.span * transform.pixels_per_meter;
        drawVectors(ball_x, ball_y, state, reference_length / parameters.gravity, reference_length / max_speed, ink);
        context.save();
        context.fillStyle = TRACE_COLOR;
        context.strokeStyle = "#ffffff";
        context.lineWidth = 2;
        context.beginPath();
        context.arc(ball_x, ball_y, BALL_RADIUS * ui_scale, 0, 2 * Math.PI);
        context.fill();
        context.stroke();
        context.restore();

        /* Game mode hook — remove together with game.js */
        if (typeof globalThis.projectile_game_overlay === "function") {
            globalThis.projectile_game_overlay(context, transform, { time, total_time, ball_x: state.x, ball_y: state.y });
        }
        return state;
    }

    /* updateFormulas: refresh substitution text and result for every formula card.
       Notation follows the course formulary: u0 horizontal / v0 vertical initial
       velocity components, formulas as separate scalar equations */
    function updateFormulas(state) {
        const speed = parameters.initial_speed;
        const angle_degrees = parameters.launch_angle_degrees;
        const h0 = parameters.initial_height;
        const g = parameters.gravity;
        const angle = launchAngle();
        const u0 = calc.velocityX(speed, angle);
        const v0 = calc.velocityY(speed, angle, g, 0);
        const time = state.time;
        const flight_time = totalFlightTime();
        const cards = {
            u0: { substitution: `${formatNumber(speed)} × cos(${angle_degrees}°)`, result: `${formatNumber(u0)} m/s` },
            v0: { substitution: `${formatNumber(speed)} × sin(${angle_degrees}°)`, result: `${formatNumber(v0)} m/s` },
            x: { substitution: `${formatNumber(u0)} × ${formatNumber(time)} + 0`, result: `${formatNumber(state.x)} m` },
            y: {
                substitution: `−${formatNumber(g)} × ${formatNumber(time)}²/2 + ${formatOperand(v0)} × ${formatNumber(time)} + ${formatNumber(h0)}`,
                result: `${formatNumber(state.y)} m`,
            },
            u: { substitution: `u₀ = ${formatNumber(u0)}`, result: `${formatNumber(state.velocity_x)} m/s` },
            v: { substitution: `−${formatNumber(g)} × ${formatNumber(time)} + ${formatOperand(v0)}`, result: `${formatNumber(state.velocity_y)} m/s` },
            a: { substitution: strings.formula_a_note[current_language], result: `a_y = −${formatNumber(g)} m/s²` },
            weight: {
                substitution: `${formatNumber(PROJECTILE_MASS)} × ${formatNumber(g)}`,
                result: `${formatNumber(calc.weightForce(PROJECTILE_MASS, g))} N`,
            },
            energy: {
                substitution: `${formatNumber(PROJECTILE_MASS)} × ${formatNumber(state.speed)}²/2 + ${formatNumber(PROJECTILE_MASS)} × ${formatNumber(g)} × ${formatNumber(state.y)}`,
                result: `${formatNumber(state.energy.mechanical)} J`,
            },
            flight_time: {
                substitution: `(${formatOperand(v0)} + √(${formatOperand(v0)}² + 2 × ${formatNumber(g)} × ${formatNumber(h0)})) / ${formatNumber(g)}`,
                result: `${formatNumber(flight_time)} s`,
            },
            max_height: {
                substitution: v0 > 0 ? `${formatNumber(h0)} + ${formatNumber(v0)}² / (2 × ${formatNumber(g)})` : `${formatNumber(h0)} (v₀ ≤ 0)`,
                result: `${formatNumber(calc.maxHeight(h0, speed, angle, g))} m`,
            },
            range: {
                substitution: `${formatNumber(u0)} × ${formatNumber(flight_time)}`,
                result: `${formatNumber(calc.horizontalRange(h0, speed, angle, g))} m`,
            },
        };
        for (const [key, content] of Object.entries(cards)) {
            document.getElementById(`sub_${key}`).textContent = content.substitution;
            document.getElementById(`res_${key}`).textContent = content.result;
        }
    }

    /* buildGraphSeries: time series of the flight, rebuilt with the parameters */
    function buildGraphSeries(total_time) {
        const series = { x: [], y: [], u: [], v: [], a_x: [], a_y: [], kinetic: [], potential: [], mechanical: [] };
        const duration = Math.max(total_time, 1e-9);
        for (let i = 0; i <= GRAPH_SAMPLES; i++) {
            const state = stateAt(duration * i / GRAPH_SAMPLES);
            series.x.push([state.time, state.x]);
            series.y.push([state.time, state.y]);
            series.u.push([state.time, state.velocity_x]);
            series.v.push([state.time, state.velocity_y]);
            series.a_x.push([state.time, 0]);
            series.a_y.push([state.time, -parameters.gravity]);
            series.kinetic.push([state.time, state.energy.kinetic]);
            series.potential.push([state.time, state.energy.potential]);
            series.mechanical.push([state.time, state.energy.mechanical]);
        }
        return series;
    }

    /* drawGraph: the selected time graph with the live cursor */
    function drawGraph(time) {
        const target = document.getElementById("graph_canvas");
        const definitions = {
            positions: { unit: "m", series: [{ label: "x", color: "#1976d2", points: graph_series.x }, { label: "y", color: "#d32f2f", points: graph_series.y }] },
            velocities: { unit: "m/s", series: [{ label: "u", color: "#1976d2", points: graph_series.u }, { label: "v", color: "#d32f2f", points: graph_series.v }] },
            accelerations: { unit: "m/s²", series: [{ label: "aₓ", color: "#1976d2", points: graph_series.a_x }, { label: "a_y", color: "#d32f2f", points: graph_series.a_y }] },
            energy: {
                unit: "J",
                series: [
                    { label: "E_c", color: KINETIC_COLOR, points: graph_series.kinetic },
                    { label: "E_p", color: POTENTIAL_COLOR, points: graph_series.potential },
                    { label: "E_m", color: MECHANICAL_COLOR, points: graph_series.mechanical },
                ],
            },
        };
        const definition = definitions[current_graph];
        const graph_scale = Math.min(Math.max(Math.min(target.clientWidth / 260, target.clientHeight / 150), 0.85), 1.8);
        graph.drawTimeGraph(target, definition.series, { cursor_time: time, unit: definition.unit, scale: graph_scale });
    }

    /* render: draw the scene and the graph, refresh time display, timeline and formulas */
    function render() {
        syncCanvasSize(canvas);
        const time = Math.min(simulation_time, totalFlightTime());
        document.getElementById("time_display").textContent = `t = ${formatNumber(time)} s`;
        document.getElementById("timeline").value = time;
        const state = drawScene(time);
        updateFormulas(state);
        if (!isGameMode()) {
            drawGraph(time);
        }
    }

    /* animationFrame: advance simulation time while playing (the landing is held
       briefly, then rewound to t = 0), then render */
    function animationFrame(timestamp) {
        if (is_playing) {
            if (last_frame_timestamp !== null) {
                const delta_seconds = Math.min((timestamp - last_frame_timestamp) / 1000, 0.05);
                simulation_time += delta_seconds * playback_speed;
                if (simulation_time >= totalFlightTime()) {
                    simulation_time = totalFlightTime();
                    setPlaying(false);
                    rewind_timestamp = timestamp + END_HOLD_MILLISECONDS;
                }
            }
            last_frame_timestamp = timestamp;
        }
        if (rewind_timestamp !== null && timestamp >= rewind_timestamp) {
            rewind_timestamp = null;
            simulation_time = 0;
            if (is_looping) {
                setPlaying(true);
            }
        }
        render();
        requestAnimationFrame(animationFrame);
    }

    /* setPlaying: toggle play state and keep the button label in sync */
    function setPlaying(playing) {
        rewind_timestamp = null;
        is_playing = playing;
        last_frame_timestamp = null;
        document.getElementById("play_pause_button").textContent = playing ? strings.pause[current_language] : strings.play[current_language];
    }

    /* stepTime: shift simulation time by a signed amount, clamped to [0, flight time] */
    function stepTime(delta_seconds) {
        rewind_timestamp = null;
        simulation_time = Math.min(Math.max(simulation_time + delta_seconds, 0), totalFlightTime());
    }

    /* buildVectorRow: one toggle button per arrow (scene and free-body diagram) */
    function buildVectorRow(container) {
        const row = document.createElement("div");
        row.className = "parameter-row";
        const label = document.createElement("span");
        label.className = "row-label";
        label.dataset.i18n = "vectors_title";
        const group = document.createElement("div");
        group.className = "vector-buttons";
        for (const key of VECTORS) {
            const button = document.createElement("button");
            button.type = "button";
            button.id = `vector_${key}`;
            button.dataset.i18n = `vector_${key}`;
            button.classList.toggle("active", shown[key]);
            button.setAttribute("aria-pressed", String(shown[key]));
            button.addEventListener("click", () => {
                shown[key] = !shown[key];
                button.classList.toggle("active", shown[key]);
                button.setAttribute("aria-pressed", String(shown[key]));
            });
            group.append(button);
        }
        row.append(label, group);
        container.append(row);
    }

    /* buildControls: one compact row (label, number, unit, slider) per parameter,
       then the arrow toggles */
    function buildControls() {
        const container = document.getElementById("parameter_rows");
        for (const config of parameter_config) {
            const row = document.createElement("div");
            row.className = "parameter-row";
            const head = document.createElement("div");
            head.className = "row-head";
            const label = document.createElement("label");
            label.dataset.i18n = config.key;
            label.htmlFor = `slider_${config.key}`;
            const unit = document.createElement("span");
            unit.className = "unit";
            unit.textContent = config.unit;
            const slider = document.createElement("input");
            slider.type = "range";
            slider.id = `slider_${config.key}`;
            const number = document.createElement("input");
            number.type = "number";
            number.id = `number_${config.key}`;
            for (const input of [slider, number]) {
                input.min = config.min;
                input.max = config.max;
                input.step = config.step;
                input.value = parameters[config.key];
            }
            slider.addEventListener("input", () => applyParameter(config.key, slider.value, number));
            number.addEventListener("input", () => applyParameter(config.key, number.value, slider));
            const value_wrap = document.createElement("div");
            value_wrap.className = "value-wrap";
            value_wrap.append(number, unit);
            head.append(label, value_wrap);
            row.append(head, slider);
            container.append(row);
        }
        buildVectorRow(container);
    }

    /* applyParameter: update a parameter from either input, mirror it, rebuild */
    function applyParameter(key, raw_value, mirror_input) {
        const value = Number(raw_value);
        const config = parameter_config.find((entry) => entry.key === key);
        if (raw_value === "" || !Number.isFinite(value) || value < config.min || value > config.max) {
            return;
        }
        parameters[key] = value;
        mirror_input.value = raw_value;
        rebuild();
    }

    /* buildSpeedButtons: segmented ×0.5 … ×4 playback speed control */
    function buildSpeedButtons() {
        const container = document.getElementById("speed_buttons");
        for (const speed of SPEED_OPTIONS) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = `×${speed}`;
            button.classList.toggle("active", speed === playback_speed);
            button.addEventListener("click", () => {
                playback_speed = speed;
                for (const sibling of container.children) {
                    sibling.classList.toggle("active", sibling === button);
                }
            });
            container.append(button);
        }
    }

    /* buildGraphTabs: one button per time graph */
    function buildGraphTabs() {
        const container = document.getElementById("graph_tabs");
        for (const definition of GRAPHS) {
            const button = document.createElement("button");
            button.type = "button";
            button.id = `graph_tab_${definition.key}`;
            button.textContent = definition.label;
            button.classList.toggle("active", definition.key === current_graph);
            button.addEventListener("click", () => {
                current_graph = definition.key;
                for (const sibling of container.children) {
                    sibling.classList.toggle("active", sibling === button);
                }
            });
            container.append(button);
        }
    }

    /* applyLanguage: swap every known data-i18n element and persist the choice */
    function applyLanguage(language) {
        current_language = language;
        localStorage.setItem("simulator_language", language);
        document.documentElement.lang = language;
        for (const element of document.querySelectorAll("[data-i18n]")) {
            const entry = strings[element.dataset.i18n];
            if (entry) {
                element.textContent = entry[language];
            }
        }
        document.getElementById("reset_button").title = strings.reset_hint[language];
        document.getElementById("loop_button").title = strings.loop_hint[language];
        for (const definition of GRAPHS) {
            document.getElementById(`graph_tab_${definition.key}`).title = strings[`graph_${definition.key}`][language];
        }
        document.getElementById("language_toggle").textContent = language === "fr" ? "EN" : "FR";
        setPlaying(is_playing);
    }

    /* init: build controls, bind transport and language, start the render loop */
    function init() {
        buildControls();
        buildSpeedButtons();
        buildGraphTabs();
        document.getElementById("play_pause_button").addEventListener("click", () => {
            if (!is_playing && simulation_time >= totalFlightTime()) {
                simulation_time = 0;
            }
            setPlaying(!is_playing);
        });
        document.getElementById("loop_button").addEventListener("click", (event) => {
            is_looping = !is_looping;
            event.currentTarget.classList.toggle("active", is_looping);
            event.currentTarget.setAttribute("aria-pressed", String(is_looping));
        });
        document.getElementById("reset_button").addEventListener("click", () => {
            simulation_time = 0;
            setPlaying(false);
        });
        document.getElementById("step_back_button").addEventListener("click", () => stepTime(-TIME_STEP));
        document.getElementById("step_forward_button").addEventListener("click", () => stepTime(TIME_STEP));
        document.getElementById("timeline").addEventListener("input", (event) => {
            rewind_timestamp = null;
            simulation_time = Number(event.target.value);
        });
        document.getElementById("language_toggle").addEventListener("click", () => {
            applyLanguage(current_language === "fr" ? "en" : "fr");
        });
        rebuild();
        applyLanguage(current_language);
        requestAnimationFrame(animationFrame);
    }

    init();
})();
