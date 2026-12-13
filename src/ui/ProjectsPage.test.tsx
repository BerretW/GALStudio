import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createExampleProjects } from '../core/project/examples';
import { ProjectsPage } from './ProjectsPage';

vi.mock('../core/project/storage', () => ({
  getProjectAccess: (id: string) => id === 'shared' ? 'reader' : 'owner',
}));

const demo = createExampleProjects()[0];
const own = { ...demo, id: 'own', name: 'Vlastní návrh', isExample: false };
const shared = { ...demo, id: 'shared', name: 'Sdílená ukázka' };
const props = {
  projects: [demo, own, shared],
  activeProject: own,
  isDirty: false,
  onOpen: vi.fn(),
  onCreate: vi.fn(),
  onImport: vi.fn(),
  onExport: vi.fn(),
  onRename: vi.fn(),
  onDuplicate: vi.fn(),
  onDelete: vi.fn(),
};

describe('ProjectsPage', () => {
  it('starts in own projects and keeps shared demos out of the demo folder', () => {
    const html = renderToStaticMarkup(<ProjectsPage {...props} />);
    expect(html).toContain('Vlastní návrh');
    expect(html).not.toContain('Sdílená ukázka');
    expect(html).toMatch(/Demo projekty<\/span><span[^>]*>1<\/span>/);
    expect(html).toMatch(/Sdílené se mnou<\/span><span[^>]*>1<\/span>/);
  });

  it('shows the shared folder for a newly accepted shared project', () => {
    const html = renderToStaticMarkup(
      <ProjectsPage {...props} activeProject={shared} initialProjectId="shared" />
    );
    expect(html).toContain('Sdílená ukázka');
    expect(html).toContain('pouze čtení');
    expect(html).not.toContain('Vlastní návrh');
  });
});
