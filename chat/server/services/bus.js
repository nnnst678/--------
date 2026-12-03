import { EventEmitter } from 'node:events';

export const createBus = () => new EventEmitter();
