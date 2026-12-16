import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import type { Session } from "../auth/session.js";
import type { FieldValues } from "./ExhibitionFields.js";
import { exhibitionCreationOf } from "./exhibitions-api.js";
import { failureOf, newExhibitionOf } from "./new-exhibition.js";
import { exhibitionPathOf } from "./studio-view.js";

const EMPTY_FIELDS: FieldValues = { title: "", description: "", lang: undefined };

// Spec 010 FR-014, FR-020: the creation form's fields, what it names as missing once submitted, and the creation. A
// created exhibition opens its editor, and the creation stays on its way until it has opened, so the form sends no second
// one meanwhile; a failed creation keeps what was typed.
export const useNewExhibition = (session: Session) => {
  const [fields, setFields] = useState(EMPTY_FIELDS);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const { mutate, data, isPending } = useMutation(exhibitionCreationOf(session));
  const [isCreated, setIsCreated] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setIsSubmitted(true);
    const newExhibition = newExhibitionOf(fields);
    if (newExhibition === undefined) return;
    mutate(newExhibition, {
      onSuccess: (result) => {
        if (!("id" in result)) return;
        setIsCreated(true);
        location.assign(exhibitionPathOf(result.id));
      },
    });
  };

  return { fields, isSubmitted, isCreating: isPending || isCreated, failure: failureOf(data), setFields, handleSubmit };
};
