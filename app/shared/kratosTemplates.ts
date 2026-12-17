/** Small editable starting points. Application registration depends on the
 * application's binding unit and the actual prototype geometry. */
export function component(name: string, kind: string) {
  if (!/^[A-Z][A-Za-z0-9_]*$/.test(name)) throw Error("Use a C++ class name");
  const headers: Record<string, string> = {
    Process: "processes/process.h",
    Element: "includes/element.h",
    Condition: "includes/condition.h",
    ConstitutiveLaw: "includes/constitutive_law.h",
  };
  if (!Object.hasOwnProperty.call(headers, kind)) throw Error("Choose Process, Element, Condition or ConstitutiveLaw");
  const stem = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const process = kind === "Process";
  const method = process ? "    void Execute() override;" : "    std::string Info() const override;";
  const header = `#pragma once
#include "${headers[kind]}"

namespace Kratos {
class ${name} : public ${kind} {
public:
    KRATOS_CLASS_POINTER_DEFINITION(${name});
    using ${kind}::${kind};
${method}
};
} // namespace Kratos
`;
  const source = `#include "${stem}.h"

namespace Kratos {
${process ? "void " + name + "::Execute() {\n    // Implement the process here.\n}" : "std::string " + name + '::Info() const { return "' + name + '"; }'}
} // namespace Kratos
`;
  const binding = `// Include ${stem}.h in your application's Python binding unit.
// Add this declaration inside the binding function with module m.
pybind11::class_<${name}, ${name}::Pointer, ${kind}>(m, "${name}")${process ? ".def(pybind11::init<>())" : ""};
`;
  const test = `import unittest
import KratosMultiphysics as KM

class Test${name}(unittest.TestCase):
    def test_registration(self):
        # Replace KM with your application module for an application binding.
        self.assertTrue(issubclass(KM.${name}, KM.${kind}))

if __name__ == "__main__":
    unittest.main()
`;
  return {
    [stem + ".h"]: header,
    [stem + ".cpp"]: source,
    [stem + ".binding.inc"]: binding,
    ["test_" + stem + ".py"]: test,
  };
}
