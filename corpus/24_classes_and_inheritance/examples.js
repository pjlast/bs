// Basic class with public field initializer, getter/setter, static members, and fluent `return this`.
class Counter {
  count = 0;
  static defaultStep = 1;

  constructor(initial) {
    this.count = initial;
  }

  get value() {
    return this.count;
  }

  set value(next) {
    this.count = next;
  }

  add(delta) {
    this.count += delta;
    return this;
  }

  static makeDefault() {
    return new Counter(Counter.defaultStep);
  }
}

const c = Counter.makeDefault().add(4).add(5);
const cv = c.value;
//    ^? number
c.value = 20;
const cv2 = c.value;
//    ^? number

// Inheritance with `extends`, `super(...)`, and `super.method()`.
class Animal {
  constructor(name) {
    this.name = name;
  }
  speak() {
    return this.name + " makes a sound";
  }
}

class Dog extends Animal {
  constructor(name, breed) {
    super(name);
    this.breed = breed;
  }
  speak() {
    return super.speak() + " (woof)";
  }
}

const dog = new Dog("Rex", "collie");
const dogSpeech = dog.speak();
//    ^? string

// `instanceof` narrowing across base and derived classes.
function labelEntity(entity) {
  if (entity instanceof Dog) {
    return entity.breed;
  }
  return entity.name;
}
const lDog = labelEntity(dog);
//    ^? string
const lAnimal = labelEntity(new Animal("Fox"));
//    ^? string

// Polymorphic constructor call-site isolation.
class Box {
  constructor(val) {
    this.val = val;
  }
  get() {
    return this.val;
  }
}
const numBox = new Box(42);
const numVal = numBox.get();
//    ^? 42
const strBox = new Box("hi");
const strVal = strBox.get();
//    ^? string

// `super({})` constructor guard pruning (`"hook" in cfg` is false on `{}`).
class Configurable {
  constructor(cfg) {
    this.ran = false;
    if ("hook" in cfg) {
      cfg.hook();
      this.ran = true;
    }
  }
}
class PlainConfig extends Configurable {
  constructor() {
    super({});
  }
}
const pc = new PlainConfig();
const pcRan = pc.ran;
//    ^? boolean

console.log("cv:", cv);
console.log("cv2:", cv2);
console.log("dogSpeech:", dogSpeech);
console.log("lDog:", lDog);
console.log("lAnimal:", lAnimal);
console.log("numVal:", numVal);
console.log("strVal:", strVal);
console.log("pcRan:", pcRan);
