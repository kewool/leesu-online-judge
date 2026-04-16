describe('AppController', () => {
  it('returns a healthy status payload', () => {
    process.env.JWT_ACCESS_SECRET = 'test-access-secret-1234';
    process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-1234';
    process.env.INTERNAL_SERVICE_TOKEN = 'test-internal-token-1234';
    process.env.MAIN_DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.APP_REDIS_URL = 'redis://:test@localhost:6379/0';
    process.env.S3_ENDPOINT = 'http://localhost:9000';
    process.env.S3_REGION = 'ap-northeast-2';
    process.env.S3_ACCESS_KEY = 'test-access-key';
    process.env.S3_SECRET_KEY = 'test-secret-key';
    process.env.S3_BUCKET_PROBLEMS = 'test-problems';
    process.env.S3_BUCKET_SUBMISSIONS = 'test-submissions';

    const { AppController } = require('./app.controller') as typeof import('./app.controller');
    const controller = new AppController();
    const result = controller.health();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('online-judge-api');
    expect(typeof result.timestamp).toBe('string');
  });
});
