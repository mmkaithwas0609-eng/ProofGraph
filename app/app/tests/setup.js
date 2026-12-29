// Shared test setup: jest-dom matchers (toBeInTheDocument, ...) and a clean screen after every test.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => cleanup());
