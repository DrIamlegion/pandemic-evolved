/**
 * The two slash commands, as Discord wants them declared. `register-commands.mjs` PUTs this array, and
 * the harness checks it against Discord's limits (names, description lengths, choices), so the Worker
 * and the registration cannot drift apart.
 */

import { DIFFICULTIES, PATHOGENS } from "./replay.mjs";

const choice = (entry) => ({ name: entry.name, value: entry.id });

export const COMMANDS = [
  {
    name: "seed",
    description: "Turn a seed into the replay link for that run",
    dm_permission: false,
    options: [
      {
        type: 4, // INTEGER
        name: "seed",
        description: "The run's seed number",
        required: true,
        min_value: 1,
        max_value: 2_147_483_647,
      },
      { type: 3, name: "pathogen", description: "The strain", choices: PATHOGENS.map(choice) },
      { type: 3, name: "difficulty", description: "How hard the world fights back", choices: DIFFICULTIES.map(choice) },
      {
        type: 3,
        name: "origin",
        description: "Patient zero (start typing to search)",
        autocomplete: true,
        max_length: 32,
      },
      { type: 4, name: "day", description: "Fast-forward the run to this day", min_value: 0, max_value: 100_000 },
    ],
  },
  {
    name: "bug",
    description: "Report a bug with a seed, day and difficulty",
    dm_permission: false,
  },
];
