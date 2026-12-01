/*
 * main.js — Pendulum page logic, same layout as the wagon loop: fixed scene (no
 * zoom or pan; the frame is proportional to the rope length L, so the picture
 * never moves and only rescales when L changes), ceiling mount, dashed swing
 * circle, vertical reference and angle θ, rope with its length, traveled trace,
 * the bob with P / T / ΣF / v / a and the components P_t / P_n of the weight and
 * a_θ / a_r of the acceleration (every arrow can be shown or hidden), drawn per
 * unit mass so that a = P/m + T/m closes graphically. The free space of the
 * canvas holds the free-body diagram (the same arrows with their values) and the
 * energy bars (E_c, E_p, E_m), plus the legend. Transport over a precomputed RK4
 * trajectory (rewound to t = 0 shortly after the end, or replayed in a loop),
 * compact parameters (θ₀, v₀, L, m, g), live formulas in the course
 * circular-motion notation (v = L ω, a_r = −L ω², a_θ = L α) and one tabbed time
 * graph. Classic script (works via file://); reads the globals of calcul.js,
 * canvas_draw.js, scene_overlays.js and graph_plot.js.
 */
(() => {
    const calc = globalThis.pendulum_calcul;
    const draw = globalThis.canvas_draw;
    const graph = globalThis.canvas_graph;
    const overlay = globalThis.scene_overlays;
    const { isDark, inkColor, syncCanvasSize } = overlay;

    const strings = {
        page_title: { fr: "Pendule", en: "Pendulum" },
        assumption: {
            fr: "Hypothèses : masse m ponctuelle au bout d'une tige rigide de masse négligeable et de longueur L (la tige peut pousser comme tirer), pivot fixe sans frottement, air négligé, g uniforme. θ est mesuré depuis la verticale descendante (positif dans le sens trigonométrique) ; α = −(g/L) sin(θ) est intégré numériquement (RK4), sans approximation des petits angles. Forces appliquées : le poids P = m g et la tension T de la tige. Énergie potentielle comptée depuis le point le plus bas.",
            en: "Assumptions: point mass m at the end of a rigid massless rod of length L (the rod can push as well as pull), frictionless fixed pivot, air neglected, uniform g. θ is measured from the downward vertical (positive counter-clockwise); α = −(g/L) sin(θ) is integrated numerically (RK4), without the small-angle approximation. Applied forces: the weight P = m g and the rod tension T. Potential energy measured from the lowest point.",
        },
        controls_title: { fr: "Paramètres", en: "Parameters" },
        graphs_title: { fr: "Graphe", en: "Graph" },
        graph_angle: { fr: "Position angulaire θ (°)", en: "Angular position θ (°)" },
        graph_speed: { fr: "Vitesse tangentielle v (m/s)", en: "Tangential speed v (m/s)" },
        graph_accelerations: { fr: "Accélérations a_θ, a_r (m/s²)", en: "Accelerations a_θ, a_r (m/s²)" },
        graph_tension: { fr: "Tension T et poids P (N)", en: "Tension T and weight P (N)" },
        play: { fr: "Lancer", en: "Play" },
        pause: { fr: "Pause", en: "Pause" },
        reset: { fr: "⟲", en: "⟲" },
        reset_hint: { fr: "Revenir à t = 0", en: "Back to t = 0" },
        step_back: { fr: "−0,1 s", en: "−0.1 s" },
        step_forward: { fr: "+0,1 s", en: "+0.1 s" },
        loop: { fr: "↻", en: "↻" },
        loop_hint: { fr: "Rejouer en boucle", en: "Replay in a loop" },
        initial_angle_degrees: { fr: "Position initiale θ₀", en: "Initial position θ₀" },
        initial_speed: { fr: "Vitesse tangentielle v₀", en: "Tangential speed v₀" },
        rod_length: { fr: "Longueur de la tige L", en: "Rod length L" },
        mass: { fr: "Masse m", en: "Mass m" },
        gravity: { fr: "Pesanteur g", en: "Gravity g" },
        legend_weight: { fr: "Poids P", en: "Weight P" },
        legend_tension: { fr: "Tension T", en: "Tension T" },
        legend_velocity: { fr: "Vitesse v", en: "Velocity v" },
        legend_acceleration: { fr: "Accélération a", en: "Acceleration a" },
        legend_force: { fr: "Résultante ΣF", en: "Net force ΣF" },
        legend_parts: { fr: "Composantes", en: "Components" },
        fbd_title: { fr: "Bilan des forces", en: "Free-body diagram" },
        energy_title: { fr: "Énergie", en: "Energy" },
        vectors_title: { fr: "Flèches affichées", en: "Arrows shown" },
        vector_weight: { fr: "P", en: "P" },
        vector_tension: { fr: "T", en: "T" },
        vector_net: { fr: "ΣF", en: "ΣF" },
        vector_velocity: { fr: "v", en: "v" },
        vector_acceleration: { fr: "a", en: "a" },
        vector_weight_parts: { fr: "P_t, P_n", en: "P_t, P_n" },
        vector_acceleration_parts: { fr: "a_θ, a_r", en: "a_θ, a_r" },
        formula_theta: { fr: "Position angulaire", en: "Angular position" },
        formula_theta_note: { fr: "intégration numérique (RK4)", en: "numerical integration (RK4)" },
        formula_x: { fr: "Position horizontale", en: "Horizontal position" },
        formula_y: { fr: "Position verticale", en: "Vertical position" },
        formula_v: { fr: "Vitesse tangentielle", en: "Tangential speed" },
        formula_a_theta: { fr: "Accélération tangentielle", en: "Tangential acceleration" },
        formula_a_r: { fr: "Accélération radiale", en: "Radial acceleration" },
        formula_tension: { fr: "Tension", en: "Tension" },
        formula_energy: { fr: "Conservation de l'énergie", en: "Energy conservation" },
        formula_period: { fr: "Période (petits angles)", en: "Period (small angles)" },
        formula_weight: { fr: "Poids", en: "Weight" },
    };

    const parameter_config = [
        { key: "initial_angle_degrees", min: -180, max: 180, step: 1, unit: "°" },
        { key: "initial_speed", min: -10, max: 10, step: 0.1, unit: "m/s" },
        { key: "rod_length", min: 0.5, max: 5, step: 0.1, unit: "m" },
        { key: "mass", min: 0.1, max: 5, step: 0.1, unit: "kg" },
        { key: "gravity", min: 1, max: 25, step: 0.01, unit: "m/s²" },
    ];
    const parameters = {
        initial_angle_degrees: 60,
        initial_speed: 0,
        rod_length: 2,
        mass: 1,
        gravity: 9.81,
    };
    const GRAPHS = [
        { key: "angle", label: "θ" },
        { key: "speed", label: "v" },
        { key: "accelerations", label: "a" },
        { key: "tension", label: "T" },
    ];

    const SPEED_OPTIONS = [0.5, 1, 2, 4];
    const TIME_STEP = 0.1;
    const END_HOLD_MILLISECONDS = 800;
    const SIMULATION_DURATION = 20;
    const SIMULATION_RATE = 240;
    const GRAPH_STRIDE = 24;
    const TRACE_STRIDE = 4;
    const VECTORS = ["weight", "tension", "net", "velocity", "acceleration", "weight_parts", "acceleration_parts"];
    const FRAME = { left: -1.25, right: 1.25, bottom: -1.22, top: 0.3 };
    const FORCE_LENGTH_RATIO = 0.55;
    const VELOCITY_LENGTH_RATIO = 0.5;
    const BOB_RADIUS = 10;
    const WEIGHT_COLOR = "#d32f2f";
    const TENSION_COLOR = "#8e24aa";
    const TRACE_COLOR = "#1976d2";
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
    let current_graph = "angle";
    let trajectory = [];
    let graph_series = null;
    let max_force_per_mass = 1;
    let max_speed = 1;
    let ui_scale = 1;
    const shown = { weight: true, tension: true, net: true, velocity: true, acceleration: false, weight_parts: false, acceleration_parts: false };

    /* formatNumber: locale-aware number with 2 decimals (comma in FR, dot in EN),
       true minus sign, no "−0,00" */
    function formatNumber(value) {
        const rounded = Math.abs(value) < 0.005 ? 0 : value;
        return number_formatters[current_language].format(rounded).replace("-", "−");
    }

    /* formatOperand: like formatNumber, but negative values are parenthesized */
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

    /* isGameMode: game mode hides the formulas and graphs */
    function isGameMode() {
        /* Game mode hook — remove together with game.js */
        return document.body.classList.contains("game-mode");
    }

    /* stateOf: one RK4 sample with the derived quantities: speed, tension,
       accelerations (a_θ = −g sin(θ), a_r = −L ω²) and energies */
    function stateOf(sample) {
        const { rod_length, mass, gravity } = parameters;
        const angle = sample.angle;
        const omega = sample.angular_velocity;
        return {
            time: sample.time,
            angle,
            angular_velocity: omega,
            x: calc.bobX(rod_length, angle),
            y: calc.bobY(rod_length, angle),
            speed: calc.tangentialSpeed(rod_length, omega),
            tension: calc.tension(mass, gravity, rod_length, angle, omega),
            a_theta: -gravity * Math.sin(angle),
            a_r: -rod_length * omega * omega,
            energy: calc.energies(mass, gravity, rod_length, angle, omega),
        };
    }

    /* stateAt: derived state of the trajectory sample closest to a time */
    function stateAt(time) {
        const index = Math.min(Math.max(Math.round(time * SIMULATION_RATE), 0), trajectory.length - 1);
        return stateOf(trajectory[index]);
    }

    /* rebuild: RK4 trajectory, arrow scales and graph series for the current parameters */
    function rebuild() {
        trajectory = calc.simulate(
            calc.degToRad(parameters.initial_angle_degrees),
            parameters.initial_speed / parameters.rod_length,
            parameters.gravity,
            parameters.rod_length,
            1 / SIMULATION_RATE,
            SIMULATION_DURATION * SIMULATION_RATE,
        );
        max_force_per_mass = parameters.gravity;
        max_speed = 1e-9;
        for (let i = 0; i < trajectory.length; i += TRACE_STRIDE) {
            const state = stateOf(trajectory[i]);
            max_force_per_mass = Math.max(max_force_per_mass, Math.abs(state.tension) / parameters.mass, Math.hypot(state.a_theta, state.a_r));
            max_speed = Math.max(max_speed, Math.abs(state.speed));
        }
        graph_series = buildGraphSeries();
        simulation_time = Math.min(simulation_time, SIMULATION_DURATION);
    }

    /* directions: unit tangent t (direction of increasing θ) and inner normal n
       (from the bob toward the pivot), world axes with y up */
    function directions(angle) {
        return {
            tangent: { x: Math.cos(angle), y: Math.sin(angle) },
            inner: { x: -Math.sin(angle), y: Math.cos(angle) },
        };
    }

    /* drawVectors: the arrows ticked in the panel, from one point; world vectors
       per unit mass (y up) scaled to pixels, the velocity with its own scale */
    function drawVectors(center_x, center_y, state, force_scale, velocity_scale, ink) {
        const gravity = parameters.gravity;
        const { tangent, inner } = directions(state.angle);
        const tension = state.tension / parameters.mass;
        const centripetal = -state.a_r;
        const acceleration = {
            x: state.a_theta * tangent.x + centripetal * inner.x,
            y: state.a_theta * tangent.y + centripetal * inner.y,
        };
        const arrow = (world, scale, options) => vector(center_x, center_y, world.x * scale, -world.y * scale, options);
        if (shown.weight_parts) {
            const along = -gravity * Math.sin(state.angle);
            const across = -gravity * Math.cos(state.angle);
            arrow({ x: along * tangent.x, y: along * tangent.y }, force_scale, { color: WEIGHT_COLOR, dash: [5, 4], line_width: 1.6, label: "P_t" });
            arrow({ x: across * inner.x, y: across * inner.y }, force_scale, { color: WEIGHT_COLOR, dash: [5, 4], line_width: 1.6, label: "P_n" });
        }
        if (shown.acceleration_parts) {
            arrow({ x: state.a_theta * tangent.x, y: state.a_theta * tangent.y }, force_scale, { color: ink, dash: [2, 4], line_width: 1.4, label: "a_θ" });
            arrow({ x: centripetal * inner.x, y: centripetal * inner.y }, force_scale, { color: ink, dash: [2, 4], line_width: 1.4, label: "a_r" });
        }
        if (shown.weight) {
            arrow({ x: 0, y: -gravity }, force_scale, { color: WEIGHT_COLOR, label: "P" });
        }
        if (shown.tension) {
            arrow({ x: tension * inner.x, y: tension * inner.y }, force_scale, { color: TENSION_COLOR, label: "T" });
        }
        if (shown.net) {
            arrow(acceleration, force_scale, { color: ink, line_width: 4, label: "ΣF" });
        }
        if (shown.acceleration) {
            arrow(acceleration, force_scale, { color: ink, dash: [2, 4], line_width: 2, label: "a" });
        }
        if (shown.velocity) {
            arrow({ x: state.speed * tangent.x, y: state.speed * tangent.y }, velocity_scale, { color: ink, dash: [7, 5], line_width: 2, label: "v" });
        }
    }

    /* drawMount: hatched ceiling block above the pivot */
    function drawMount(transform) {
        const pivot_x = transform.toScreenX(0);
        const pivot_y = transform.toScreenY(0);
        const half_width = 0.3 * parameters.rod_length * transform.pixels_per_meter;
        const thickness = 12 * ui_scale;
        context.save();
        context.beginPath();
        context.rect(pivot_x - half_width, pivot_y - thickness, 2 * half_width, thickness);
        context.fillStyle = isDark() ? "rgba(161, 136, 127, 0.16)" : "rgba(141, 110, 99, 0.12)";
        context.fill();
        context.strokeStyle = isDark() ? "#a1887f" : "#8d6e63";
        context.lineWidth = 1.5;
        context.stroke();
        context.clip();
        context.strokeStyle = isDark() ? "rgba(161, 136, 127, 0.3)" : "rgba(141, 110, 99, 0.24)";
        context.lineWidth = 1;
        context.beginPath();
        for (let offset = pivot_x - half_width - thickness; offset < pivot_x + half_width; offset += 10) {
            context.moveTo(offset, pivot_y);
            context.lineTo(offset + thickness, pivot_y - thickness);
        }
        context.stroke();
        context.restore();
    }

    /* drawSwingGuides: dashed swing circle, vertical reference and angle θ */
    function drawSwingGuides(transform, state, ink) {
        const pivot_x = transform.toScreenX(0);
        const pivot_y = transform.toScreenY(0);
        const radius = parameters.rod_length * transform.pixels_per_meter;
        context.save();
        context.strokeStyle = "rgba(120, 130, 145, 0.5)";
        context.lineWidth = 1.2;
        context.setLineDash([5, 7]);
        context.beginPath();
        context.arc(pivot_x, pivot_y, radius, 0, 2 * Math.PI);
        context.stroke();
        context.strokeStyle = ink;
        context.globalAlpha = 0.6;
        context.setLineDash([4, 4]);
        context.beginPath();
        context.moveTo(pivot_x, pivot_y);
        context.lineTo(pivot_x, pivot_y + 1.08 * radius);
        context.stroke();
        context.setLineDash([]);
        const arc_radius = 0.28 * radius;
        context.beginPath();
        context.arc(pivot_x, pivot_y, arc_radius, Math.PI / 2, Math.PI / 2 - state.angle, state.angle > 0);
        context.stroke();
        context.globalAlpha = 1;
        context.fillStyle = ink;
        context.font = font(12, "italic");
        context.textAlign = "center";
        context.textBaseline = "middle";
        const middle = state.angle / 2;
        context.fillText("θ", pivot_x + (arc_radius + 10 * ui_scale) * Math.sin(middle), pivot_y + (arc_radius + 10 * ui_scale) * Math.cos(middle));
        context.restore();
    }

    /* drawTrace: path already traveled up to the current time */
    function drawTrace(transform, time) {
        const last = Math.min(Math.round(time * SIMULATION_RATE), trajectory.length - 1);
        context.save();
        context.strokeStyle = TRACE_COLOR;
        context.globalAlpha = 0.6;
        context.lineWidth = 2.4;
        context.lineCap = "round";
        context.beginPath();
        for (let i = 0; i <= last; i += TRACE_STRIDE) {
            const screen_x = transform.toScreenX(calc.bobX(parameters.rod_length, trajectory[i].angle));
            const screen_y = transform.toScreenY(calc.bobY(parameters.rod_length, trajectory[i].angle));
            if (i === 0) {
                context.moveTo(screen_x, screen_y);
            } else {
                context.lineTo(screen_x, screen_y);
            }
        }
        context.lineTo(transform.toScreenX(calc.bobX(parameters.rod_length, trajectory[last].angle)), transform.toScreenY(calc.bobY(parameters.rod_length, trajectory[last].angle)));
        context.stroke();
        context.restore();
    }

    /* drawRod: rod from the pivot to the bob, its length written along it */
    function drawRod(transform, state, ink) {
        const pivot_x = transform.toScreenX(0);
        const pivot_y = transform.toScreenY(0);
        const bob_x = transform.toScreenX(state.x);
        const bob_y = transform.toScreenY(state.y);
        context.save();
        context.strokeStyle = ink;
        context.lineWidth = 2.5;
        context.beginPath();
        context.moveTo(pivot_x, pivot_y);
        context.lineTo(bob_x, bob_y);
        context.stroke();
        context.fillStyle = ink;
        context.beginPath();
        context.arc(pivot_x, pivot_y, 4 * ui_scale, 0, 2 * Math.PI);
        context.fill();
        const side = state.angle >= 0 ? 1 : -1;
        context.translate((pivot_x + bob_x) / 2 - side * Math.cos(state.angle) * 12 * ui_scale, (pivot_y + bob_y) / 2 - side * Math.sin(state.angle) * 12 * ui_scale);
        context.rotate(Math.atan2(bob_y - pivot_y, bob_x - pivot_x) + (bob_x < pivot_x ? Math.PI : 0));
        context.font = font(12, "italic bold");
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(`L = ${formatNumber(parameters.rod_length)} m`, 0, 0);
        context.restore();
    }

    /* drawFreeBodyBox: the bob alone with the arrows ticked in the panel and
       their values (forces per unit mass × m; the velocity on its own scale) */
    function drawFreeBodyBox(box, ink, state) {
        const { mass, gravity } = parameters;
        const net_per_mass = Math.hypot(state.a_theta, state.a_r);
        const lines = [];
        if (shown.weight) {
            lines.push({ content: `P = ${formatNumber(mass * gravity)} N`, color: WEIGHT_COLOR });
        }
        if (shown.weight_parts) {
            lines.push({ content: `P_t = ${formatNumber(mass * gravity * Math.abs(Math.sin(state.angle)))} N   P_n = ${formatNumber(mass * gravity * Math.abs(Math.cos(state.angle)))} N`, color: WEIGHT_COLOR });
        }
        if (shown.tension) {
            lines.push({ content: `T = ${formatNumber(state.tension)} N`, color: TENSION_COLOR });
        }
        if (shown.net) {
            lines.push({ content: `ΣF = ${formatNumber(mass * net_per_mass)} N`, color: ink });
        }
        if (shown.acceleration) {
            lines.push({ content: `a = ${formatNumber(net_per_mass)} m/s²`, color: ink });
        }
        if (shown.acceleration_parts) {
            lines.push({ content: `a_θ = ${formatNumber(state.a_theta)}   a_r = ${formatNumber(state.a_r)} m/s²`, color: ink });
        }
        if (shown.velocity) {
            lines.push({ content: `v = ${formatNumber(state.speed)} m/s`, color: ink });
        }
        const largest = Math.max(gravity, Math.abs(state.tension) / mass, net_per_mass);
        overlay.drawFreeBodyCard(context, ui_scale, box, {
            title: strings.fbd_title[current_language],
            lines,
            ink,
            body_color: TRACE_COLOR,
            body_stroke: "#ffffff",
            drawArrows: (center_x, center_y, length) => drawVectors(center_x, center_y, state, length / largest, length / max_speed, ink),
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
            { key: "legend_tension", color: TENSION_COLOR, dash: [], width: 3 },
            { key: "legend_velocity", color: ink, dash: [6, 4], width: 2 },
            { key: "legend_acceleration", color: ink, dash: [2, 3], width: 2 },
            { key: "legend_force", color: ink, dash: [], width: 5 },
        ].filter((item) => item.key !== "legend_force" || shown.net);
        if (shown.weight_parts || shown.acceleration_parts) {
            items.push({ key: "legend_parts", color: shown.weight_parts ? WEIGHT_COLOR : ink, dash: [5, 4], width: 1.6 });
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
        const length = parameters.rod_length;
        ui_scale = overlay.uiScale(canvas.width, canvas.height);
        const frame = { left: FRAME.left * length, right: FRAME.right * length, bottom: FRAME.bottom * length, top: FRAME.top * length };
        const { transform, boxes } = overlay.layoutScene(canvas.width, canvas.height, ui_scale, frame);

        context.clearRect(0, 0, canvas.width, canvas.height);
        draw.drawGrid(context, transform.toScreenX, transform.toScreenY, transform.bounds, { font: font(11) });
        drawMount(transform);
        drawSwingGuides(transform, state, ink);
        drawTrace(transform, time);
        drawRod(transform, state, ink);
        drawFreeBodyBox(boxes.free_body, ink, state);
        drawEnergyBox(boxes.energy, ink, state);
        drawLegend(ink);

        const bob_x = transform.toScreenX(state.x);
        const bob_y = transform.toScreenY(state.y);
        const force_scale = FORCE_LENGTH_RATIO * length * transform.pixels_per_meter / max_force_per_mass;
        const velocity_scale = VELOCITY_LENGTH_RATIO * length * transform.pixels_per_meter / max_speed;
        drawVectors(bob_x, bob_y, state, force_scale, velocity_scale, ink);
        context.save();
        context.fillStyle = TRACE_COLOR;
        context.strokeStyle = "#ffffff";
        context.lineWidth = 2;
        context.beginPath();
        context.arc(bob_x, bob_y, BOB_RADIUS * ui_scale, 0, 2 * Math.PI);
        context.fill();
        context.stroke();
        context.restore();

        /* Game mode hook — remove together with game.js */
        if (typeof globalThis.pendulum_game_overlay === "function") {
            globalThis.pendulum_game_overlay(context, transform, {
                time,
                angle: state.angle,
                angular_velocity: state.angular_velocity,
                speed: state.speed,
                tension: state.tension,
            });
        }
        return state;
    }

    /* updateFormulas: refresh substitution text and result for every formula card,
       using the course circular-motion notation (v = L ω, a_r = −L ω², a_θ = L α) */
    function updateFormulas(state) {
        const { rod_length, mass, gravity: g, initial_speed, initial_angle_degrees } = parameters;
        const theta_degrees = calc.radToDeg(state.angle);
        const omega = state.angular_velocity;
        const energy_speed = calc.speedFromEnergy(calc.degToRad(initial_angle_degrees), initial_speed, state.angle, g, rod_length);
        const cards = {
            theta: { substitution: strings.formula_theta_note[current_language], result: `θ = ${formatNumber(theta_degrees)}°` },
            x: { substitution: `${formatNumber(rod_length)} × sin(${formatOperand(theta_degrees)}°)`, result: `${formatNumber(state.x)} m` },
            y: { substitution: `−${formatNumber(rod_length)} × cos(${formatOperand(theta_degrees)}°)`, result: `${formatNumber(state.y)} m` },
            v: { substitution: `${formatNumber(rod_length)} × ${formatOperand(omega)}`, result: `${formatNumber(state.speed)} m/s` },
            a_theta: { substitution: `−${formatNumber(g)} × sin(${formatOperand(theta_degrees)}°)`, result: `${formatNumber(state.a_theta)} m/s²` },
            a_r: { substitution: `−${formatNumber(rod_length)} × ${formatOperand(omega)}²`, result: `${formatNumber(state.a_r)} m/s²` },
            tension: {
                substitution: `${formatNumber(mass)} × (${formatNumber(g)} × cos(${formatOperand(theta_degrees)}°) + ${formatNumber(rod_length)} × ${formatOperand(omega)}²)`,
                result: `${formatNumber(state.tension)} N`,
            },
            energy: {
                substitution: `√(${formatOperand(initial_speed)}² + 2 × ${formatNumber(g)} × ${formatNumber(rod_length)} × (cos(${formatOperand(theta_degrees)}°) − cos(${formatOperand(initial_angle_degrees)}°)))`,
                result: `‖v‖ = ${formatNumber(energy_speed)} m/s`,
            },
            period: { substitution: `2π × √(${formatNumber(rod_length)} / ${formatNumber(g)})`, result: `${formatNumber(calc.smallAnglePeriod(rod_length, g))} s` },
            weight: { substitution: `${formatNumber(mass)} × ${formatNumber(g)}`, result: `${formatNumber(mass * g)} N` },
        };
        for (const [key, content] of Object.entries(cards)) {
            document.getElementById(`sub_${key}`).textContent = content.substitution;
            document.getElementById(`res_${key}`).textContent = content.result;
        }
    }

    /* buildGraphSeries: time series of the trajectory, rebuilt with it */
    function buildGraphSeries() {
        const series = { angle: [], speed: [], a_theta: [], a_r: [], tension: [], weight: [] };
        for (let i = 0; i < trajectory.length; i += GRAPH_STRIDE) {
            const state = stateOf(trajectory[i]);
            series.angle.push([state.time, calc.radToDeg(state.angle)]);
            series.speed.push([state.time, state.speed]);
            series.a_theta.push([state.time, state.a_theta]);
            series.a_r.push([state.time, state.a_r]);
            series.tension.push([state.time, state.tension]);
            series.weight.push([state.time, parameters.mass * parameters.gravity]);
        }
        return series;
    }

    /* drawGraph: the selected time graph with the live cursor */
    function drawGraph(time) {
        const target = document.getElementById("graph_canvas");
        const definitions = {
            angle: { unit: "°", series: [{ label: "θ", color: "#1976d2", points: graph_series.angle }] },
            speed: { unit: "m/s", series: [{ label: "v", color: "#1976d2", points: graph_series.speed }] },
            accelerations: { unit: "m/s²", series: [{ label: "a_θ", color: "#1976d2", points: graph_series.a_theta }, { label: "a_r", color: "#d32f2f", points: graph_series.a_r }] },
            tension: { unit: "N", series: [{ label: "T", color: TENSION_COLOR, points: graph_series.tension }, { label: "P", color: WEIGHT_COLOR, points: graph_series.weight }] },
        };
        const definition = definitions[current_graph];
        const graph_scale = Math.min(Math.max(Math.min(target.clientWidth / 260, target.clientHeight / 150), 0.85), 1.8);
        graph.drawTimeGraph(target, definition.series, { cursor_time: time, unit: definition.unit, scale: graph_scale });
    }

    /* render: draw the scene and the graph, refresh time display, timeline and formulas */
    function render() {
        syncCanvasSize(canvas);
        const time = Math.min(simulation_time, SIMULATION_DURATION);
        document.getElementById("time_display").textContent = `t = ${formatNumber(time)} s`;
        document.getElementById("timeline").value = time;
        const state = drawScene(time);
        updateFormulas(state);
        if (!isGameMode()) {
            drawGraph(time);
        }
    }

    /* animationFrame: advance simulation time while playing (the end of the run is
       held briefly, then rewound to t = 0), then render */
    function animationFrame(timestamp) {
        if (is_playing) {
            if (last_frame_timestamp !== null) {
                const delta_seconds = Math.min((timestamp - last_frame_timestamp) / 1000, 0.05);
                simulation_time += delta_seconds * playback_speed;
                if (simulation_time >= SIMULATION_DURATION) {
                    simulation_time = SIMULATION_DURATION;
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

    /* stepTime: shift simulation time by a signed amount, clamped to the run */
    function stepTime(delta_seconds) {
        rewind_timestamp = null;
        simulation_time = Math.min(Math.max(simulation_time + delta_seconds, 0), SIMULATION_DURATION);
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

    /* applyParameter: update a parameter from either input, mirror it, rebuild the trajectory */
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
            if (!is_playing && simulation_time >= SIMULATION_DURATION) {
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
