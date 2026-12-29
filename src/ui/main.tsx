import { render } from 'preact';
import { Session } from '../storage/session.ts';
import { App } from './app.tsx';

const session = new Session(localStorage);
render(<App session={session} />, document.getElementById('app')!);
void session.start();

