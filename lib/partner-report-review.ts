import {z} from "zod";
export const reviewedReportContent=z.object({
 performed_at:z.string().datetime({offset:true}),findings:z.string().trim().min(1).max(5000),actions:z.string().trim().min(1).max(5000),next_steps:z.string().trim().min(1).max(3000),
 details:z.object({template:z.enum(["sav","installation"]),answers:z.record(z.string().max(5000))}).strict().nullable().optional(),
}).strict();
export const reportReviewCommand=z.object({action:z.literal("reviewReport"),report: z.string().uuid(),operation:z.string().uuid(),expected:z.number().int().min(0),
 content:reviewedReportContent.nullable(),comment:z.string().trim().max(3000),visibility:z.enum(["internal","customer"]),reason:z.string().trim().min(1).max(500),
}).strict().refine(value=>value.content||value.comment,{message:"Ajoutez une correction ou un commentaire."});
export type ReportReview={id:string;actor_id:string;actor_label:string;created_at:string;revision:number;content:z.infer<typeof reviewedReportContent>|null;comment:string;visibility:"internal"|"customer";reason:string};
export function reviewedFieldReport(report:import('./partner-field').FieldReport,reviews:ReportReview[]):import('./partner-field').FieldReport{
 const corrected=reviews.filter(row=>row.content).at(-1);
 return {...report,...corrected?.content,customerSigner:null,
 correctionNote:corrected?"Version corrigée le "+corrected.created_at+" par "+corrected.actor_label+". La signature de la version initiale ne porte pas sur ces corrections.":"Version de consultation. Original conservé.",
 customerComments:reviews.filter(row=>row.visibility==='customer'&&row.comment).map(row=>row.comment)};
}
