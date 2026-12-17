/*
 * calcul.js — Physics of the rope-simulation sandbox, step 2: the bar of
 * length L is cut into N rigid sections joined by frictionless hinges, the
 * upper end hinged to a fixed pivot. The mass of each uniform section is
 * lumped half on each of its two end nodes, so the free end carries half the
 * mass of an inner node (the pivot node is fixed). Released at rest from the
 * horizontal under uniform gravity.
 * Each fixed time step is split into substeps: free fall of the nodes
 * (semi-implicit Euler), then several projection passes that restore every
 * section length (position-based dynamics, corrections weighted by inverse
 * mass), then velocities taken from the corrected displacement.
 * World frame: origin at the pivot, x to the right, y upward, SI units.
 */
(function () {
    "use strict";

    /* createInitialState: N + 1 nodes at rest along a straight line at the initial angle */
    function createInitialState(parameters) {
        const section_length = parameters.length / parameters.section_count;
        const nodes = [];
        for (let i = 0; i <= parameters.section_count; i++) {
            nodes.push({
                x: i * section_length * Math.sin(parameters.initial_angle),
                y: -i * section_length * Math.cos(parameters.initial_angle),
                velocity_x: 0,
                velocity_y: 0
            });
        }
        return { nodes };
    }

    /* nodeInverseMasses: relative inverse masses — pivot 0 (fixed), inner nodes 1, free end 2 (half mass) */
    function nodeInverseMasses(section_count) {
        const inverse_masses = [0];
        for (let i = 1; i <= section_count; i++) {
            inverse_masses.push(i === section_count ? 2 : 1);
        }
        return inverse_masses;
    }

    /* projectSectionLengths: move both ends of each section along it until its length is L / N again */
    function projectSectionLengths(positions, inverse_masses, section_length) {
        for (let i = 0; i < positions.length - 1; i++) {
            const first = positions[i];
            const second = positions[i + 1];
            const inverse_mass_sum = inverse_masses[i] + inverse_masses[i + 1];
            const delta_x = second.x - first.x;
            const delta_y = second.y - first.y;
            const distance = Math.hypot(delta_x, delta_y);
            if (inverse_mass_sum === 0 || distance === 0) {
                continue;
            }
            const correction = (distance - section_length) / (distance * inverse_mass_sum);
            first.x += inverse_masses[i] * correction * delta_x;
            first.y += inverse_masses[i] * correction * delta_y;
            second.x -= inverse_masses[i + 1] * correction * delta_x;
            second.y -= inverse_masses[i + 1] * correction * delta_y;
        }
    }

    /* stepSimulation: one fixed time step made of substeps (free fall, length projection, velocity update) */
    function stepSimulation(state, parameters) {
        const substep = parameters.time_step / parameters.substep_count;
        const section_length = parameters.length / parameters.section_count;
        const inverse_masses = nodeInverseMasses(parameters.section_count);
        let nodes = state.nodes;

        for (let substep_index = 0; substep_index < parameters.substep_count; substep_index++) {
            const positions = nodes.map((node, i) => {
                if (inverse_masses[i] === 0) {
                    return { x: node.x, y: node.y };
                }
                const velocity_y = node.velocity_y - parameters.gravity * substep;
                return { x: node.x + node.velocity_x * substep, y: node.y + velocity_y * substep };
            });
            for (let pass = 0; pass < parameters.projection_passes; pass++) {
                projectSectionLengths(positions, inverse_masses, section_length);
            }
            nodes = positions.map((position, i) => ({
                x: position.x,
                y: position.y,
                velocity_x: (position.x - nodes[i].x) / substep,
                velocity_y: (position.y - nodes[i].y) / substep
            }));
        }
        return { nodes };
    }

    globalThis.rope_calcul = {
        createInitialState,
        nodeInverseMasses,
        stepSimulation
    };
})();
