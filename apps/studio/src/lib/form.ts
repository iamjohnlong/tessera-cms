import { FormApi } from "@tanstack/form-core";
import { type Accessor, createSignal, onSettled } from "solid-js";
import type { z } from "zod";

/** Field path → message. Paths use the API's apiId notation, e.g. `seo.metaTitle`. */
export type FormErrors = Record<string, string>;

export interface StudioForm<Values> {
  values: Accessor<Values>;
  isSubmitting: Accessor<boolean>;
  errors: Accessor<FormErrors>;
  setValue: <Name extends keyof Values & string>(name: Name, value: Values[Name]) => void;
  /** Shows errors from the server next to their fields. */
  setErrors: (errors: FormErrors) => void;
  submit: () => Promise<void>;
  reset: (values?: Values) => void;
}

/**
 * TanStack Form (`@tanstack/form-core`) bound to Solid 2 signals, until `@tanstack/solid-form`
 * supports Solid 2. Form-core owns values and submission state; `schema` validates on submit.
 */
export function createForm<Values extends Record<string, unknown>>(options: {
  defaultValues: Values;
  schema?: z.ZodType<Values>;
  onSubmit: (values: Values) => Promise<void> | void;
}): StudioForm<Values> {
  const [errors, setErrors] = createSignal<FormErrors>({});
  const form = new FormApi({
    defaultValues: options.defaultValues,
    onSubmit: async ({ value }) => {
      const parsed = options.schema?.safeParse(value);
      if (parsed && !parsed.success) {
        setErrors(
          Object.fromEntries(
            parsed.error.issues.map((issue) => [issue.path.join("."), issue.message]),
          ),
        );
        return;
      }
      setErrors({});
      await options.onSubmit(parsed?.data ?? value);
    },
  });
  const [state, setState] = createSignal(form.state);

  onSettled(() => {
    const unmount = form.mount();
    const subscription = form.store.subscribe(() => setState(form.state));
    return () => {
      subscription.unsubscribe();
      unmount();
    };
  });

  return {
    values: () => state().values,
    isSubmitting: () => state().isSubmitting,
    errors,
    setValue: (name, value) => {
      form.setFieldValue(name as never, value as never);
      setErrors((current) => {
        if (!(name in current)) return current;
        const { [name]: _cleared, ...rest } = current;
        return rest;
      });
    },
    setErrors,
    submit: () => form.handleSubmit(),
    reset: (values) => {
      form.reset(values);
      setErrors({});
    },
  };
}
