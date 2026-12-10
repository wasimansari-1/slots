const n = () => {
    let e = (r) => {};
    return {
      promise: new Promise((r) => {
        e = r;
      }),
      resolve: e,
    };
  },
  o = (e) => e.reduce((s, r) => s.then(r), Promise.resolve());
export { n as M, o as S };
