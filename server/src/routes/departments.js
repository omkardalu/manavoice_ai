import { Router } from 'express';
import {
  DEPARTMENTS,
  DEPARTMENT_SOURCES,
  GENERAL_EMERGENCY,
  GVMC_CALL_CENTRE,
} from '../data/departments.js';

export function createDepartmentsRouter() {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({
      departments: DEPARTMENTS,
      constants: {
        gvmcCallCentre: GVMC_CALL_CENTRE,
        generalEmergency: GENERAL_EMERGENCY,
      },
      sources: DEPARTMENT_SOURCES,
    });
  });

  return router;
}
