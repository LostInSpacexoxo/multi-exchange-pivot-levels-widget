import { mock } from './mock.mjs';

const state = await mock();
state.unref();
