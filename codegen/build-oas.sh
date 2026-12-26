#!/bin/bash

set -eux -o pipefail

version=$1 # e.g. 2024-07
update_pin=${2:-} # pass --update-pin to check out the apis repo's latest main
modules=("db_control" "db_data" "inference" "assistant_control" "assistant_data" "assistant_evaluation" "admin")

destination="src/pinecone-generated-ts-fetch"
build_dir="build"

case "$update_pin" in
"" | "--update-pin") ;;
*)
	echo "Unrecognized argument: $update_pin (expected --update-pin or nothing)" >&2
	exit 1
	;;
esac

require_apis_submodule_initialized() {
	# An uninitialized submodule leaves codegen/apis as an empty directory. `pushd`
	# into it still succeeds, and git then walks up to this repository's own
	# .git, so any git command run from there would operate on the client repo
	# instead of the submodule. Fail before that can happen.
	if [ ! -e "codegen/apis/.git" ]; then
		echo "codegen/apis is not initialized (submodule directory is empty)." >&2
		echo "Run 'git submodule update --init' and re-run this script." >&2
		exit 1
	fi
}

update_apis_repo() {
	require_apis_submodule_initialized

	if [ "$update_pin" = "--update-pin" ]; then
		echo "Checking out codegen/apis at the apis repo's latest main"
		echo "This does not update this repository's recorded pin -- commit the new codegen/apis pointer separately if you want to keep it"
		pushd codegen/apis
			git fetch
			git checkout main
			git pull
		popd
	else
		echo "Checking out codegen/apis at the commit pinned by this repository"
		git submodule update --init -- codegen/apis
	fi

	pushd codegen/apis
		just clean
		just build
	popd
}

verify_spec_version() {
	local version=$1
	echo "Verifying spec version $version exists in apis repo"
	if [ -z "$version" ]; then
		echo "Version is required"
		exit 1
	fi

	verify_directory_exists "codegen/apis/_build/${version}"
}

verify_file_exists() {
	local filename=$1
	if [ ! -f "$filename" ]; then
		echo "File does not exist at $filename"
		exit 1
	fi
}

verify_directory_exists() {
	local directory=$1
	if [ ! -d "$directory" ]; then
		echo "Directory does not exist at $directory"
		exit 1
	fi
}

generate_client() {
	local module_name=$1

	oas_file="codegen/apis/_build/${version}/${module_name}_${version}.oas.yaml"

	verify_file_exists $oas_file

	# Cleanup previous build files
	echo "Cleaning up previous build files"
	rm -rf "${build_dir}"
	mkdir -p "${build_dir}"

	patched_oas_file="${build_dir}/$(basename "$oas_file")"
	node codegen/strip-validation-only-composition.mjs "$oas_file" "$patched_oas_file"

	# Generate client module
	docker run --rm -v $(pwd):/workspace openapitools/openapi-generator-cli:v7.0.0 generate \
		--input-spec "/workspace/$patched_oas_file" \
		--generator-name typescript-fetch \
		--output "/workspace/${build_dir}/client"

	# Copy the generated module to the correct location
	rm -rf "${destination}/${module_name}"
	mkdir -p "${destination}/${module_name}"
	cp -r ${build_dir}/client/* "${destination}/${module_name}"

	# Keep the request header aligned with the generated spec for every module.
	echo "export const X_PINECONE_API_VERSION = '${version}';" > ${destination}/${module_name}/api_version.ts
	echo "export * from './api_version';" >> ${destination}/${module_name}/index.ts
}

# BSD sed (macOS) requires an explicit empty string for in-place edits; GNU sed does not.
if [[ "$(uname -s)" == "Darwin" ]]; then
	sedi() { sed -i '' "$@"; }
else
	sedi() { sed -i "$@"; }
fi

# Generated TypeScript code attempts to internally map OpenAPI fields that begin
# with "_" to a non-underscored alternative. Along with a polymorphic object,
# this causes collisions and headaches. We massage the generated models to
# maintain the original field names from the OpenAPI spec and circumvent
# the remapping behavior as this is simpler for now than creating a fully
# custom java generator class.
#
# The `\([^a-zA-Z0-9_]\)` guards keep these substitutions from matching inside
# longer identifiers (e.g. `backup_id:`, `.sourceIndexId`), and make them
# idempotent so re-running against already-patched files is a no-op.
fix_id_field() {
	local file=$1
	sedi \
		-e 's/\([^a-zA-Z0-9_]\)id:/\1_id:/g' \
		-e 's/^id:/_id:/' \
		-e "s/'id'/'_id'/g" \
		-e 's/"id"/"_id"/g' \
		-e 's/\.id\([^a-zA-Z0-9_]\)/\._id\1/g' \
		-e 's/\.id$/\._id/' \
		"$file"
}

fix_score_field() {
	local file=$1
	sedi \
		-e 's/\([^a-zA-Z0-9_]\)score:/\1_score:/g' \
		-e 's/^score:/_score:/' \
		-e "s/'score'/'_score'/g" \
		-e 's/"score"/"_score"/g' \
		-e 's/\.score\([^a-zA-Z0-9_]\)/\._score\1/g' \
		-e 's/\.score$/\._score/' \
		"$file"
}

# The generator also camel-cases the spec's `_remove_fields` property to
# `removeFields` (stripping the leading underscore). Restore the original
# name so the property is not duplicated in the request body by the `...value`
# spread in the model's ToJSON. The `[?]*` group preserves an optional marker
# on the property declaration.
fix_remove_fields_field() {
	local file=$1
	sedi \
		-e 's/\([^a-zA-Z0-9_]\)removeFields\([?]*\):/\1_remove_fields\2:/g' \
		-e 's/^removeFields\([?]*\):/_remove_fields\1:/' \
		-e "s/'removeFields'/'_remove_fields'/g" \
		-e 's/"removeFields"/"_remove_fields"/g' \
		-e 's/\.removeFields\([^a-zA-Z0-9_]\)/\._remove_fields\1/g' \
		-e 's/\.removeFields$/\._remove_fields/' \
		"$file"
}

# `_clauses` shares the match object with the user's own document fields, so the
# generator's `clauses` would overwrite a document field of that name.
fix_clauses_field() {
	local file=$1
	sedi \
		-e 's/\([^a-zA-Z0-9_]\)clauses\([?]*\):/\1_clauses\2:/g' \
		-e 's/^clauses\([?]*\):/_clauses\1:/' \
		-e "s/'clauses'/'_clauses'/g" \
		-e 's/"clauses"/"_clauses"/g' \
		-e 's/\.clauses\([^a-zA-Z0-9_]\)/\._clauses\1/g' \
		-e 's/\.clauses$/\._clauses/' \
		"$file"
}

# Models are skipped when absent so that regenerating older spec versions
# (which predate the document operations) does not fail under `set -e`.
clean_oas_underscore_manipulation() {
	local models_dir="${destination}/db_data/models"

	for file in Hit.ts DocumentSearchMatch.ts; do
		[ -f "${models_dir}/${file}" ] || continue
		fix_id_field "${models_dir}/${file}"
		fix_score_field "${models_dir}/${file}"
	done

	for file in UpsertRecord.ts DocumentRecord.ts FetchedDocumentRecord.ts UpdateDocumentRecord.ts ListedDocumentRecord.ts; do
		[ -f "${models_dir}/${file}" ] || continue
		fix_id_field "${models_dir}/${file}"
	done

	if [ -f "${models_dir}/UpdateDocumentRecord.ts" ]; then
		fix_remove_fields_field "${models_dir}/UpdateDocumentRecord.ts"
	fi

	# Not DocumentSearchFusion.ts: the spec's `fusion.clauses` has no underscore.
	if [ -f "${models_dir}/DocumentSearchMatch.ts" ]; then
		fix_clauses_field "${models_dir}/DocumentSearchMatch.ts"
	fi
}

# The generator cannot express an `anyOf` of scalar types. Given a schema that
# is a union of primitives it emits a concrete `interface` instead of a union:
# the members are silently dropped, and the resulting type lies about what the
# API accepts. Two `db_data` schemas hit this, in different ways:
#
#   MetadataValue      -> `export interface MetadataValue {}`, an empty
#                         interface. Every member is gone. `{}` accepts any
#                         non-nullish value, so it is not merely wrong but
#                         actively hostile: `Partial<T>` metadata (whose values
#                         include `undefined`) stops type-checking against it,
#                         while a nested object -- which the API rejects --
#                         passes.
#   DocumentFieldValue -> the shape of its last `$ref` member, `SparseValues`
#                         (`{indices, values}`), so a plain `string` field value
#                         does not type-check.
#
# Both are pure passthrough at runtime (`FromJSON`/`ToJSON` return the value
# unchanged), so this is a type-level fix only. Rewrite each as the union the
# spec actually declares, keeping the `FromJSON`/`FromJSONTyped`/`ToJSON`
# surface the importing models rely on. `instanceOf*` is dropped: it is
# meaningless for a scalar union and nothing imports it.
#
# Same failure mode as `fix_index_schema_field_legacy` below; see that comment.
write_scalar_union_model() {
	local name=$1
	local union=$2
	local extra_imports=$3
	local description=$4
	local file="${destination}/db_data/models/${name}.ts"
	[ -f "$file" ] || return 0
	cat > "$file" << TYPESCRIPT
/* tslint:disable */
/* eslint-disable */
/**
 * Pinecone Data Plane API
 * Pinecone is a vector database that makes it easy to search and retrieve billions of high-dimensional vectors.
 *
 * The version of the OpenAPI document: ${version}
 * Contact: support@pinecone.io
 *
 * NOTE: This class is auto generated by OpenAPI Generator (https://openapi-generator.tech).
 * https://openapi-generator.tech
 * Do not edit the class manually.
 */
${extra_imports}
/**
 * @type ${name}
 * ${description}
 * @export
 */
export type ${name} = ${union};

export function ${name}FromJSON(json: any): ${name} {
    return ${name}FromJSONTyped(json, false);
}

export function ${name}FromJSONTyped(json: any, ignoreDiscriminator: boolean): ${name} {
    return json;
}

export function ${name}ToJSON(value?: ${name} | null): any {
    return value;
}
TYPESCRIPT
}

fix_scalar_union_models() {
	write_scalar_union_model \
		"MetadataValue" \
		"string | number | boolean | Array<string>" \
		"" \
		"The value of a single metadata field. Nested objects and mixed-type lists are rejected by the API."

	write_scalar_union_model \
		"DocumentFieldValue" \
		"string | number | boolean | Array<string> | Array<number> | SparseValues" \
		"
import type { SparseValues } from './SparseValues';
" \
		"The value of a single document field. Scalar fields carry the same types as metadata; a field declared in the index schema as a dense vector carries an array of numbers, and one declared a sparse vector carries sparse values."
}

# IndexSchemaField is spec'd as anyOf: [TypedIndexSchemaField, LegacyMetadataField].
# The generator can't model this correctly: it collapses the anyOf into a concrete
# interface matching only LegacyMetadataField's shape, which silently drops every
# other property (type, dimension, metric, model, fullTextSearch) at deserialization
# time. Rewrite the file to express the union properly and dispatch on the presence
# of `type` at runtime.
#
# From 2026-10 the spec declares IndexSchemaField as one flat object, the
# generator emits it correctly, and the two member models no longer exist, so
# the rewrite applies only when they were generated.
fix_index_schema_field_legacy() {
	local models_dir="${destination}/db_control/models"
	local file="${models_dir}/IndexSchemaField.ts"
	[ -f "$file" ] || return 0
	[ -f "${models_dir}/TypedIndexSchemaField.ts" ] || return 0
	[ -f "${models_dir}/LegacyMetadataField.ts" ] || return 0
	cat > "$file" << TYPESCRIPT
/* tslint:disable */
/* eslint-disable */
/**
 * Pinecone Control Plane API
 * Pinecone is a vector database that makes it easy to search and retrieve billions of high-dimensional vectors.
 *
 * The version of the OpenAPI document: ${version}
 * Contact: support@pinecone.io
 *
 * NOTE: This class is auto generated by OpenAPI Generator (https://openapi-generator.tech).
 * https://openapi-generator.tech
 * Do not edit the class manually.
 */

import type { LegacyMetadataField } from './LegacyMetadataField';
import {
    LegacyMetadataFieldFromJSONTyped,
    LegacyMetadataFieldToJSON,
} from './LegacyMetadataField';
import type { TypedIndexSchemaField } from './TypedIndexSchemaField';
import {
    TypedIndexSchemaFieldFromJSONTyped,
    TypedIndexSchemaFieldToJSON,
} from './TypedIndexSchemaField';

/**
 * @type IndexSchemaField
 * The configuration of a single field in the index schema.
 * Typed fields (all current field types) carry a \`type\` discriminator property.
 * Legacy fields from indexes created before typed schemas were introduced carry
 * no \`type\` property and are represented as {@link LegacyMetadataField}.
 * @export
 */
export type IndexSchemaField = TypedIndexSchemaField | LegacyMetadataField;

export function IndexSchemaFieldFromJSON(json: any): IndexSchemaField {
    return IndexSchemaFieldFromJSONTyped(json, false);
}

export function IndexSchemaFieldFromJSONTyped(json: any, ignoreDiscriminator: boolean): IndexSchemaField {
    if ((json === undefined) || (json === null)) {
        return json;
    }
    if ('type' in json) {
        return TypedIndexSchemaFieldFromJSONTyped(json, ignoreDiscriminator);
    }
    return LegacyMetadataFieldFromJSONTyped(json, ignoreDiscriminator);
}

export function IndexSchemaFieldToJSON(value?: IndexSchemaField | null): any {
    if (value === undefined) {
        return undefined;
    }
    if (value === null) {
        return null;
    }
    if ('type' in value) {
        return TypedIndexSchemaFieldToJSON(value as TypedIndexSchemaField);
    }
    return LegacyMetadataFieldToJSON(value as LegacyMetadataField);
}
TYPESCRIPT
}

# These decoders assign `key: undefined` for every optional wire field the
# response omits. 9.x callers narrow their unions with `in`
# (`'type' in field`, `'podType' in deployment`, `'sparseValues' in embedding`),
# so an absent wire field must leave the key out entirely.
fix_absent_optional_keys() {
	local model file
	for model in db_control/models/IndexSchemaField db_control/models/IndexDeployment inference/models/Embedding db_data/models/DocumentSearchMatch; do
		file="${destination}/${model}.ts"
		[ -f "$file" ] || continue
		sedi \
			-e "s/^\( *\)'\([A-Za-z_]*\)': !exists(json, '\([a-z_]*\)') ? undefined : \(.*\),\$/\1...(exists(json, '\3') ? { '\2': \4 } : {}),/" \
			"$file"
	done
}

# API 2026-07 reports a Dedicated index's shard count as `manual.shards`;
# 2026-10 moved it to `dedicated.shards`. Callers who pin 2026-07 through a
# header still get the 2026-10 decoder, so read the old place when the new one
# is absent.
fix_dedicated_shards_fallback() {
	local file="${destination}/db_control/models/ReadCapacityDedicatedConfigResponse.ts"
	[ -f "$file" ] || return 0
	sedi \
		-e "s/^\( *\)'shards': !exists(json, 'shards') ? undefined : json\['shards'\],\$/\1'shards': json['shards'] ?? json['manual']?.['shards'],/" \
		"$file"
}

update_apis_repo
verify_spec_version $version

rm -rf "${destination}"
mkdir -p "${destination}"

for module in "${modules[@]}"; do
	generate_client $module
	sleep 1
done

clean_oas_underscore_manipulation
fix_index_schema_field_legacy
fix_absent_optional_keys
fix_scalar_union_models
fix_dedicated_shards_fallback

# Unknown union variants pass through instead of throwing, and absent
# `incompatible_*`/`models` arrays decode to []. See the script's header.
node codegen/open-generated-models.mjs "${destination}"

# openapi-generator v7.0.0 copies the accumulator on every mapValues key.
# Replace that reduce with a loop so map conversion stays linear.
node codegen/linear-map-values.mjs "${destination}"
