import module from 'node:module';

const polyfills: Record<string, URL> = {
    'gi://Mtk': new URL('./Mtk.ts', import.meta.url),
};

module.registerHooks({
    resolve(specifier, context, nextResolve) {
        const polyfill = polyfills[specifier];

        if (polyfill) {
            return {
                url: polyfill.href,
                shortCircuit: true,
            };
        }

        return nextResolve(specifier, context);
    },
});
