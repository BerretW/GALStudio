import type { ProjectData } from '../types';
import { createGalExamples } from './examplesGal';
import { createLabExamples } from './examplesLab';
import { createCpldExamples } from './examplesCpld';

export { createGalExamples, createLabExamples, createCpldExamples };

export function createExampleProjects(): ProjectData[] {
  return [
    ...createGalExamples(),
    ...createLabExamples(),
    ...createCpldExamples(),
  ];
}
