import { AppController } from './app.controller';

describe('AppController', () => {
  it('returns a healthy status payload', () => {
    const controller = new AppController();
    const result = controller.health();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('online-judge-orchestrator');
    expect(typeof result.timestamp).toBe('string');
  });
});
