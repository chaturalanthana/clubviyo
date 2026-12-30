package com.clubviyo.player360.core.data.profile

import com.clubviyo.player360.core.data.api.IdListDelta
import com.clubviyo.player360.core.data.api.ParameterDto
import com.clubviyo.player360.core.data.api.SyncConfigResponse
import com.clubviyo.player360.core.data.api.TemplateDefinitionDto
import com.clubviyo.player360.core.data.api.TemplateDto
import com.clubviyo.player360.core.data.api.TemplateParameterRefDto
import com.clubviyo.player360.core.data.feature.FeatureGate
import com.clubviyo.player360.core.data.offline.OfflineAccess
import com.clubviyo.player360.core.forms.FieldType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EvaluationCatalogTest {
    @Test
    fun pinsTheTemplateVersionCapturedWithTheEvaluationForm() {
        val config = SyncConfigResponse(
            serverTime = "2026-12-30T08:00:00.000Z",
            parameters = IdListDelta(
                upserts = listOf(
                    ParameterDto(
                        id = "param-1",
                        code = "work_rate",
                        name = "Work rate",
                        versionId = "param-v2",
                        version = 2,
                        valueType = "number",
                        minValue = 1.0,
                        maxValue = 5.0,
                    ),
                ),
                ids = listOf("param-1"),
            ),
            templates = IdListDelta(
                upserts = listOf(
                    TemplateDto(
                        id = "tpl-eval",
                        code = "coach_eval",
                        name = "Coach evaluation",
                        kind = "evaluation",
                        versionId = "tpl-v1",
                        version = 1,
                        definition = TemplateDefinitionDto(
                            parameters = listOf(
                                TemplateParameterRefDto(
                                    parameterId = "param-1",
                                    parameterVersionId = "param-v1",
                                    required = true,
                                    sortOrder = 0,
                                ),
                            ),
                        ),
                    ),
                    TemplateDto(
                        id = "tpl-assess",
                        code = "rapid",
                        name = "Rapid",
                        kind = "assessment",
                        versionId = "assess-v1",
                        version = 1,
                    ),
                ),
                ids = listOf("tpl-eval", "tpl-assess"),
            ),
        )

        val templates = EvaluationCatalog.evaluationTemplates(config)
        assertEquals(1, templates.size)
        val template = templates.single()
        assertEquals("tpl-v1", template.templateVersionId)
        assertEquals("evaluation", template.kind)
        assertEquals("param-v1", template.fields.single().parameterVersionId)
        assertEquals(FieldType.NUMBER, template.fields.single().type)
    }

    @Test
    fun medicalDataIsVisibleOnlyWithPermissionInsideTheMedicalWindow() {
        val cache = MedicalCache(kotlinx.serialization.json.Json { ignoreUnknownKeys = true })
        val allowed = FeatureGate(null, listOf("medical.view"), OfflineAccess.FULL, emptyList())
        val noPermission = FeatureGate(null, listOf("players.view"), OfflineAccess.FULL, emptyList())
        val expired = FeatureGate(null, listOf("medical.view"), OfflineAccess.NORMAL_ONLY, emptyList())
        assertTrue(cache.canSeeMedical(allowed))
        assertFalse(cache.canSeeMedical(noPermission))
        assertFalse(cache.canSeeMedical(expired))
    }
}
