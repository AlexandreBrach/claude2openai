import { getRouterClaude as getRouterClaude } from './getRouterClaude';
import getRouterState from './state';

const RouterFactory = () => {
  return {
    state: getRouterState(),
    claude: getRouterClaude(),
  };
};

export default RouterFactory;
