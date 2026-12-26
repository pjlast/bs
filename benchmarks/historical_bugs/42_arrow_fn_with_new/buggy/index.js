const makeWidget = () => ({ ready: true });
const w = new makeWidget();
if (!w.ready) process.exit(2);
