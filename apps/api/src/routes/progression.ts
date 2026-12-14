import type { FastifyInstance } from "fastify"

import { registerDismantleRecycleRoutes } from "./progression-parts/dismantle-recycle"
import { registerFuseRoutes } from "./progression-parts/fuse"
import { registerGrowthRoutes } from "./progression-parts/growth"
import { registerRerollSkillRoutes } from "./progression-parts/reroll-skill"
import { registerSubJobRoutes } from "./progression-parts/sub-job"

export async function progressionRoutes(app: FastifyInstance) {
  registerFuseRoutes(app)
  registerGrowthRoutes(app)
  registerDismantleRecycleRoutes(app)
  registerRerollSkillRoutes(app)
  registerSubJobRoutes(app)
}
