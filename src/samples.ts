import parallel from '../fixtures/parallel.json'
import retry from '../fixtures/retry.json'
import tie from '../fixtures/tie.json'
import { decode } from './graph'

export const samples = [parallel, retry, tie].map(decode)
