'use strict';
// Exact owner-approved originals. Integrity tests are not aesthetic approval.
const STYLE_ID='shiyi-approved-white-couple-v1';
const STYLE_REFERENCES=[
 {file:'approved-detail.png',role:'wife_white_style',key:'wife_white_sha256',sha256:'711268af11a441540d4f1c12d292d7807886b0142eb47fb01cc1b87978b6c86c'},
 {file:'approved-male-white-shrug.png',role:'male_white_style',key:'male_white_shrug_sha256',sha256:'35396a39b1b2b7b044013f9eb110b5d31f995a98b49a6582dacfb34f15ecc9f4'},
 {file:'approved-male-white-call.png',role:'male_white_action_style',key:'male_white_call_sha256',sha256:'109a744b016469f06b741fc6b7ee79ea50170cc1aedfe9ea1b7ded74a1b62e76'}
];
const STYLE_REFERENCE_HASHES=Object.fromEntries(STYLE_REFERENCES.map(r=>[r.key,r.sha256]));
const OWNER_FACE_REFERENCES=[
 {file:'face-examples/owner-face-master.png',role:'owner_face_master',sha256:'4ae5f0ce903587a037fe664c40c5533fa7f1e74175ee3d549083974552092b26'},
 {file:'face-examples/owner-face-yes.png',role:'owner_face_yes',sha256:'72605215effe42f1b23b68cc3b1ca0c0640848191de182d9c846e444ac855c6d'},
 {file:'face-examples/owner-face-laugh.png',role:'owner_face_laugh',sha256:'f122a0b30c990ea916be2f18a5358d56fa94753d169c63ea5e17085e0f99ad3b'},
 {file:'face-examples/owner-face-reluctant.png',role:'owner_face_reluctant',sha256:'510fdeb092b84c66daf1718f9f89fd9b461d557a25ea537583708415c629f03f'}
];
const STYLE_GATE_CHECKS=['no_caption_single_frame','wife_white_compared','male_white_shrug_compared','male_white_call_compared','source_clothing_preserved','natural_head_body_ratio','meaningful_bust_depth','natural_neck_shoulder_relation','balanced_head_shoulder_scale','abstraction_level_matched','single_rendering_world','illustrated_rendering','thumbnail_readability','rejected_candidates_excluded'];
module.exports={STYLE_ID,STYLE_REFERENCES,STYLE_REFERENCE_HASHES,STYLE_GATE_CHECKS,OWNER_FACE_REFERENCES};
