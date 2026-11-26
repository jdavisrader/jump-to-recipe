import '@testing-library/jest-dom';

// next/jest loads .env, whose DATABASE_URL may be production. Point tests at an
// unreachable address so no test can ever read or write a real database.
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:1/jest_no_database';

// Polyfill for Next.js Request/Response in tests
if (typeof Request === 'undefined') {
  global.Request = class Request {} as any;
}

if (typeof Response === 'undefined') {
  global.Response = class Response {} as any;
}

if (typeof Headers === 'undefined') {
  global.Headers = class Headers {} as any;
}